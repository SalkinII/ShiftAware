import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import {
  eventTransitionSchema,
  isValidTransition,
  STATUS_ORDER,
} from "@/lib/validations/event-transition";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { createAuditLog } from "@/lib/utils/audit";
import { prisma } from "@/lib/db";
import { lockEnvironmentRow } from "@/lib/repositories/environment-lock";
import { AuditAction, EntityType } from "@prisma/client";
import type { Prisma } from "@prisma/client";

const environmentRepo = new EnvironmentRepository();

export const POST = withAccess("envAdmin", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {
  const { id: environmentId } = await params;
  const body = await request.json();
  const { targetStatus } = eventTransitionSchema.parse(body);

  // A status change must not interleave with an allocation commit or a booking write of this trade
  const { oldStatus, updated } = await prisma.$transaction(async (tx) => {
    await lockEnvironmentRow(tx, environmentId);

    const eventBefore = await environmentRepo.findById(environmentId, tx);
    const oldStatus = eventBefore.status;

    const event = await environmentRepo.findByIdWithShifts(environmentId, tx);

    if (!isValidTransition(event.status, targetStatus)) {
      throw new Error(
        `Invalid transition: cannot go from ${event.status} to ${targetStatus}`,
      );
    }

    // Forward-transition prerequisites
    const currentIdx = STATUS_ORDER.indexOf(event.status);
    const targetIdx = STATUS_ORDER.indexOf(
      targetStatus as (typeof STATUS_ORDER)[number],
    );
    const isForward = targetIdx > currentIdx;

    if (isForward) {
      if (
        event.status === "PLANNING" &&
        targetStatus === "OPEN_FOR_PREFERENCES"
      ) {
        if (!event.shifts || event.shifts.length === 0) {
          throw new Error("Cannot publish: trade must have at least 1 shift");
        }
      }
    }

    const updated = await environmentRepo.update(
      environmentId,
      { status: targetStatus as Prisma.EnvironmentUpdateInput["status"] },
      tx,
    );
    return { oldStatus, updated };
  });

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: EntityType.ENVIRONMENT,
    entityId: environmentId,
    before: { status: oldStatus },
    after: { status: targetStatus },
    reason: `Status transition to ${targetStatus}`,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse(updated);
});
