import { withAccess } from "@/lib/api/withAccess";
import { byShiftPath } from "@/lib/domain/route-scopes";
import { prisma } from "@/lib/db";
import { lockEnvironmentForBookingWrite } from "@/lib/repositories/environment-lock";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createSuccessResponse,
  createNotFoundResponse,
} from "@/lib/api-errors";
/**
 * Cleanup endpoint for orphaned shifts that cannot be deleted normally.
 * Removes assignments, preferences, roles, and the shift itself.
 * Use with caution - this bypasses normal validation.
 */
export const DELETE = withAccess("envAdmin", byShiftPath, async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {
  const { id: shiftId } = await params;

  // The shift's trade decides the lock; a shift never moves to another trade
  const shiftTrade = await prisma.shift.findUnique({ where: { id: shiftId }, select: { environmentId: true } });
  if (!shiftTrade) {
    return createNotFoundResponse("Shift");
  }

  // Force delete everything in a transaction
  const shift = await prisma.$transaction(async (tx) => {
    await lockEnvironmentForBookingWrite(tx, shiftTrade.environmentId);

    // Get shift before deletion for audit log
    const shift = await tx.shift.findUnique({
      where: { id: shiftId },
      include: {
        requiredRoles: true,
        assignments: {
          include: { teamMember: true },
        },
        preferences: {
          include: { teamMember: true },
        },
      },
    });
    if (!shift) return null;

    // Delete assignments first
    await tx.assignment.deleteMany({
      where: { shiftId },
    });

    // Delete preferences
    await tx.shiftPreference.deleteMany({
      where: { shiftId },
    });

    // Delete required roles
    await tx.shiftRole.deleteMany({
      where: { shiftId },
    });

    // Finally delete the shift
    await tx.shift.delete({
      where: { id: shiftId },
    });
    return shift;
  });

  if (!shift) {
    return createNotFoundResponse("Shift");
  }

  // Get counts for reporting
  const assignmentCount = shift.assignments.length;
  const preferenceCount = shift.preferences.length;
  const roleCount = shift.requiredRoles.length;

  // Create audit log
  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: EntityType.SHIFT,
    entityId: shift.id,
    before: shift,
    reason: `Cleanup: removed ${assignmentCount} assignment(s), ${preferenceCount} preference(s), ${roleCount} role(s)`,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse({
    success: true,
    message: `Cleaned up shift ${shift.id}`,
    deleted: {
      assignments: assignmentCount,
      preferences: preferenceCount,
      roles: roleCount,
    },
  });
});
