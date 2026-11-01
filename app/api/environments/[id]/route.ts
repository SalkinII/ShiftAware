import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { withAccess } from "@/lib/api/withAccess";
import { withAuth } from "@/lib/api/withAuth";
import { isAdmin } from "@/lib/auth";
import { assertPasswordAvailable, hashPassword } from "@/lib/auth/passwords";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { assertEventStatusAllows } from "@/lib/domain/event-status";
import {
  createErrorResponse,
  createSuccessResponse,
  createForbiddenResponse,
  createUnauthorizedResponse,
  createNotFoundResponse,
} from "@/lib/api-errors";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import { updateEnvironmentSchema } from "@/lib/validations/environment";
const environmentRepo = new EnvironmentRepository();

export const GET = withAuth(withErrorHandling(async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {

  const { id } = await params;
  const event = await environmentRepo.findById(id);
  return createSuccessResponse(event);
}));

export const PUT = withAccess(
  "envAdmin",
  async (_request, ctx) => ({ environmentId: (await ctx.params).id }),
  async (request: Request, routeCtx: { params: Promise<{ id: string }> }, access) => {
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

    // Trade passwords are set by the festival admin of the trade's festival, or by the global admin
    if (adminPassword !== undefined || memberPassword !== undefined) {
      const role = access.roleIn({ environmentId: id });
      if (role !== "festivalAdmin" && role !== "global") {
        return createForbiddenResponse("Only the festival admin or the global admin sets trade passwords");
      }
    }

    // Convert date strings to Date objects for Prisma
    const eventData: Record<string, unknown> = { ...eventFields };
    if (startDate) eventData.startDate = new Date(startDate);
    if (endDate) eventData.endDate = new Date(endDate);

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
    const event = await environmentRepo.update(id, eventData as any);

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

export const DELETE = withAuth(withErrorHandling(async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {
  if (!(await isAdmin())) {
    return createUnauthorizedResponse();
  }

  const { id } = await params;

  const event = await environmentRepo.findById(id);
  if (!event) {
    return createNotFoundResponse("Event");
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
}));
