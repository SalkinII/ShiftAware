import { withAccess, requireEnvironmentIdQuery } from "@/lib/api/withAccess";
import { shiftSchema } from "@/lib/validations/shift";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { ShiftRepository } from "@/lib/repositories/shift.repository";
import { assertEventStatusAllows } from "@/lib/domain/event-status";
import { environmentFromBody } from "@/lib/domain/route-scopes";

const shiftRepo = new ShiftRepository();

export const GET = withAccess("member", (request: Request) => ({ environmentId: requireEnvironmentIdQuery(request) }), async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const environmentId = requireEnvironmentIdQuery(request);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  const where: Prisma.ShiftWhereInput = { environmentId };

  if (startDate || endDate) {
    where.startTime = {};
    if (startDate) {
      where.startTime.gte = new Date(startDate);
    }
    if (endDate) {
      where.startTime.lte = new Date(endDate);
    }
  }

  const shifts = await shiftRepo.findAllWithDetails(where);

  return createSuccessResponse(shifts);
});

export const POST = withAccess("envAdmin", environmentFromBody, async (request: Request) => {
  const body = await request.json();
  const validated = shiftSchema.parse(body);

  // Create shift with required roles
  const { requiredRoles, environmentId, templateId, ...shiftData } = validated;

  await assertEventStatusAllows(environmentId, "SHIFT_MUTATE");

  const shift = await shiftRepo.create({
    ...shiftData,
    startTime: new Date(validated.startTime),
    endTime: new Date(validated.endTime),
    environment: { connect: { id: environmentId } },
    ...(templateId ? { template: { connect: { id: templateId } } } : {}),
    requiredRoles: {
      create: requiredRoles,
    },
  });

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: EntityType.SHIFT,
    entityId: shift.id,
    after: shift,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse(shift, 201);
});
