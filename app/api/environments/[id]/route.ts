import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import { assertPasswordAvailable, hashPassword } from "@/lib/auth/passwords";
import { refreshOwnGrant } from "@/lib/auth/refresh-grant";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { FestivalRepository } from "@/lib/repositories/festival.repository";
import { assertTradeWithinFestival } from "@/lib/domain/trade-dates";
import { assertEventStatusAllows } from "@/lib/domain/event-status";
import {
  createErrorResponse,
  createSuccessResponse,
  createNotFoundResponse,
} from "@/lib/api-errors";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import { updateEnvironmentSchema } from "@/lib/validations/environment";
const environmentRepo = new EnvironmentRepository();

export const GET = withAccess("member", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {

  const { id } = await params;
  const event = await environmentRepo.findById(id);
  return createSuccessResponse(event);
});

export const PUT = withAccess(
  "envAdmin",
  byEnvironmentPath,
  async (request: Request, routeCtx: { params: Promise<{ id: string }> }) => {
    const { id } = await routeCtx.params;
    const body = await request.json();

    const validation = updateEnvironmentSchema.safeParse({ ...body, id });
    if (!validation.success) {
      return createErrorResponse(
        new Error(validation.error.errors[0].message),
        validation.error.errors[0].message,
        400,
      );
    }

    const { startDate, endDate, adminPassword, memberPassword, ...eventFields } = validation.data;

    // Convert date strings to Date objects for Prisma
    const eventData: Record<string, unknown> = { ...eventFields };
    if (startDate) eventData.startDate = new Date(startDate);
    if (endDate) eventData.endDate = new Date(endDate);

    // A date change is checked as stored plus sent, before anything is written
    if (startDate || endDate) {
      const current = await environmentRepo.findById(id);
      const festival = await new FestivalRepository().findById(current.festivalId);
      if (!festival) return createNotFoundResponse("Festival");
      assertTradeWithinFestival(
        {
          startDate: startDate ? new Date(startDate) : current.startDate,
          endDate: endDate ? new Date(endDate) : current.endDate,
        },
        festival,
      );
    }

    // Remove id from the update payload (it's in the where clause)
    delete eventData.id;

    if (adminPassword !== undefined) {
      if (adminPassword === null) {
        eventData.adminPasswordHash = null;
      } else {
        await assertPasswordAvailable(adminPassword, { environmentId: id, kind: "admin" });
        eventData.adminPasswordHash = hashPassword(adminPassword);
      }
      eventData.adminPwVersion = { increment: 1 };
    }
    if (memberPassword !== undefined) {
      if (memberPassword === null) {
        eventData.memberPasswordHash = null;
      } else {
        await assertPasswordAvailable(memberPassword, { environmentId: id, kind: "member" });
        eventData.memberPasswordHash = hashPassword(memberPassword);
      }
      eventData.memberPwVersion = { increment: 1 };
    }

    await assertEventStatusAllows(id, "EVENT_MUTATE");
    const { record: event, versions } = await environmentRepo.updateWithVersions(id, eventData as any);

    // Whoever may reach this route may set the passwords; keep their own grants valid
    if (adminPassword !== undefined) await refreshOwnGrant({ environmentId: id, kind: "admin" }, versions.admin);
    if (memberPassword !== undefined) await refreshOwnGrant({ environmentId: id, kind: "member" }, versions.member);

    // The audit entry records which fields changed, never the passwords themselves
    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: EntityType.ENVIRONMENT,
      entityId: id,
      after: { ...eventFields, startDate, endDate },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });

    return createSuccessResponse(event);
  },
);

export const DELETE = withAccess("festivalAdmin", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {

  const { id } = await params;

  const event = await environmentRepo.findById(id);
  if (!event) {
    return createNotFoundResponse("Trade");
  }

  await assertEventStatusAllows(id, "EVENT_DELETE");
  await environmentRepo.permanentDelete(id);

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: EntityType.ENVIRONMENT,
    entityId: id,
    before: { id: event.id, name: event.name, status: event.status },
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse({ success: true });
});
