import { withAccess } from "@/lib/api/withAccess";
import { BadRequestError, ForbiddenError, NotFoundError } from "@/lib/auth/access";
import { environmentOfShift } from "@/lib/domain/route-scopes";
import { createAuditLog } from "@/lib/utils/audit";
import { preferenceSchema } from "@/lib/validations/preference";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createErrorResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
import { prisma } from "@/lib/db";
import { PreferenceRepository } from "@/lib/repositories/preference.repository";
import { assertEventStatusAllows } from "@/lib/domain/event-status";

const preferenceRepo = new PreferenceRepository();

// Preferences are read for one shift in a reachable trade, or for one member within the reachable trades.
export const GET = withAccess("any", () => "session", async (request: Request, _ctx, access) => {
  const { searchParams } = new URL(request.url);
  const teamMemberId = searchParams.get("teamMemberId") || undefined;
  const shiftId = searchParams.get("shiftId") || undefined;

  if (!shiftId && !teamMemberId) throw new BadRequestError("shiftId or teamMemberId is required");

  const where: any = {};
  if (teamMemberId) where.teamMemberId = teamMemberId;
  if (shiftId) {
    const environmentId = await environmentOfShift(shiftId);
    if (access.roleIn({ environmentId }) === null) throw new NotFoundError("Shift not found");
    where.shiftId = shiftId;
  } else if (access.accessibleEnvironmentIds !== "all") {
    where.shift = { environmentId: { in: access.accessibleEnvironmentIds } };
  }
  const preferences = await preferenceRepo.findAllWithDetails(where);
  return createSuccessResponse(preferences);
});

// The shift's trade; the member must be registered there
async function preferenceTrade(request: Request) {
  const body = await request.clone().json().catch(() => ({}));
  if (typeof body.shiftId !== "string") throw new BadRequestError("shiftId is required");
  return { environmentId: await environmentOfShift(body.shiftId) };
}

export const POST = withAccess("member", preferenceTrade, async (request: Request) => {
  const body = await request.json();
  const validated = preferenceSchema.parse(body);

  const shift = await prisma.shift.findUnique({
    where: { id: validated.shiftId },
    select: { environmentId: true },
  });
  if (shift) {
    const registration = await prisma.environmentRegistration.findUnique({
      where: { memberId_environmentId: { memberId: validated.teamMemberId, environmentId: shift.environmentId } },
    });
    if (!registration) throw new ForbiddenError("This profile is not registered in this trade");
    await assertEventStatusAllows(shift.environmentId, "PREFERENCE_MUTATE");
  }

  const preference = await preferenceRepo.upsert({
    teamMemberId: validated.teamMemberId,
    shiftId: validated.shiftId,
    wantLevel: validated.wantLevel,
    notes: validated.notes,
  });

  try {
    await createAuditLog({
      action: AuditAction.PREFERENCE_SUBMIT,
      entityType: EntityType.PREFERENCE,
      entityId: preference.id,
      after: {
        shiftId: validated.shiftId,
        wantLevel: validated.wantLevel,
      },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
  } catch (auditError) {
    console.error("Audit log failed:", auditError);
  }

  return createSuccessResponse(preference);
});

// The shift named in the query
async function preferenceTradeFromQuery(request: Request) {
  const shiftId = new URL(request.url).searchParams.get("shiftId");
  if (!shiftId) throw new BadRequestError("teamMemberId and shiftId required");
  return { environmentId: await environmentOfShift(shiftId) };
}

export const DELETE = withAccess("member", preferenceTradeFromQuery, async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const teamMemberId = searchParams.get("teamMemberId");
  const shiftId = searchParams.get("shiftId");

  if (!teamMemberId || !shiftId) {
    return createErrorResponse(
      null,
      "teamMemberId and shiftId required",
      400,
    );
  }

  const shift = await prisma.shift.findUnique({
    where: { id: shiftId },
    select: { environmentId: true },
  });
  if (shift) {
    const registration = await prisma.environmentRegistration.findUnique({
      where: { memberId_environmentId: { memberId: teamMemberId, environmentId: shift.environmentId } },
    });
    if (!registration) throw new ForbiddenError("This profile is not registered in this trade");
    await assertEventStatusAllows(shift.environmentId, "PREFERENCE_MUTATE");
  }

  await preferenceRepo.deleteByCompoundKey(teamMemberId, shiftId);

  try {
    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: EntityType.PREFERENCE,
      entityId: `${teamMemberId}-${shiftId}`,
      before: { teamMemberId, shiftId },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
  } catch (auditError) {
    console.error("Audit log failed:", auditError);
  }

  return createSuccessResponse({ deleted: true });
});
