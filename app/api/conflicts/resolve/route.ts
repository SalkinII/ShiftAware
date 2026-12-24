import { withAccess } from "@/lib/api/withAccess";
import { BadRequestError } from "@/lib/auth/access";
import { environmentOfResolution } from "@/lib/domain/route-scopes";
import { prisma } from "@/lib/db";
import { assertNoCrossTradeOverlap } from "@/lib/domain/overlap";
import { lockEnvironmentForBookingWrite } from "@/lib/repositories/environment-lock";
import { createAuditLog } from "@/lib/utils/audit";
import { getShiftLabel } from "@/lib/domain/shift-label";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createErrorResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
interface ResolutionRequest {
  conflictId: string;
  resolution: {
    action: "SWAP" | "UNASSIGN" | "ASSIGN" | "REASSIGN";
    assignmentIds?: string[];
    memberId?: string;
    shiftId?: string;
    targetMemberId?: string;
    targetShiftId?: string;
  };
}

// The trade the resolution acts on; the administrator of that trade resolves the conflict
async function resolutionTrade(request: Request) {
  const { resolution } = await request.clone().json().catch(() => ({}));
  if (!resolution) throw new BadRequestError("conflictId and resolution are required");
  return { environmentId: await environmentOfResolution(resolution) };
}

export const POST = withAccess("envAdmin", resolutionTrade, async (request: Request) => {
  const body: ResolutionRequest = await request.json();
  const { conflictId, resolution } = body;

  if (!conflictId || !resolution) {
    return createErrorResponse(
      new Error("conflictId and resolution are required"),
      "Missing required fields",
      400,
    );
  }

  // Apply resolution in transaction
  const auditData: {
    action: AuditAction;
    entityType: EntityType;
    entityId: string;
    before?: unknown;
    after?: unknown;
  }[] = [];

  // The trade the resolution writes to; a shift or booking never moves to another trade
  const environmentId = await environmentOfResolution(resolution);

  const result = await prisma.$transaction(async (tx) => {
    await lockEnvironmentForBookingWrite(tx, environmentId);
    switch (resolution.action) {
      case "UNASSIGN":
        if (
          !resolution.assignmentIds ||
          resolution.assignmentIds.length === 0
        ) {
          throw new Error("assignmentIds required for UNASSIGN");
        }

        // Get assignments before deletion for audit
        const assignmentsToDelete = await tx.assignment.findMany({
          where: { id: { in: resolution.assignmentIds } },
          include: { shift: true, teamMember: true },
        });

        // Delete assignments
        await tx.assignment.deleteMany({
          where: { id: { in: resolution.assignmentIds } },
        });

        // Store audit data for after transaction
        assignmentsToDelete.forEach((assignment) => {
          auditData.push({
            action: AuditAction.DELETE,
            entityType: EntityType.ASSIGNMENT,
            entityId: assignment.id,
            before: assignment,
          });
        });

        return {
          success: true,
          message: `Unassigned ${assignmentsToDelete.length} member(s)`,
          resolved: true,
        };

      case "ASSIGN":
        if (!resolution.targetMemberId || !resolution.targetShiftId) {
          throw new Error(
            "targetMemberId and targetShiftId required for ASSIGN",
          );
        }

        // Check if assignment already exists
        const existing = await tx.assignment.findUnique({
          where: {
            shiftId_teamMemberId: {
              shiftId: resolution.targetShiftId,
              teamMemberId: resolution.targetMemberId,
            },
          },
        });

        if (existing) {
          throw new Error("Assignment already exists");
        }

        // Get shift to determine role
        const shift = await tx.shift.findUnique({
          where: { id: resolution.targetShiftId },
          include: {
            requiredRoles: true,
            template: { select: { name: true } },
          },
        });

        if (!shift) {
          throw new Error("Shift not found");
        }

        // Determine role (use first required role or default to TEAM_MEMBER)
        const requiredRole = shift.requiredRoles[0]?.role || "TEAM_MEMBER";
        const isLead = requiredRole === "SHIFT_LEAD";

        await assertNoCrossTradeOverlap(resolution.targetMemberId, shift);

        // Create assignment
        const newAssignment = await tx.assignment.create({
          data: {
            shiftId: resolution.targetShiftId,
            teamMemberId: resolution.targetMemberId,
            role: requiredRole as any,
            isLead,
            assignmentType: "MANUAL",
          },
          include: { shift: true, teamMember: true },
        });

        // Store audit data for after transaction
        auditData.push({
          action: AuditAction.CREATE,
          entityType: EntityType.ASSIGNMENT,
          entityId: newAssignment.id,
          after: newAssignment,
        });

        return {
          success: true,
          message: `Assigned ${newAssignment.teamMember.alias} to ${getShiftLabel(shift)}`,
          resolved: true,
        };

      case "REASSIGN":
        if (
          !resolution.assignmentIds ||
          resolution.assignmentIds.length !== 1 ||
          !resolution.targetShiftId
        ) {
          throw new Error(
            "Single assignmentId and targetShiftId required for REASSIGN",
          );
        }

        const assignmentToMove = await tx.assignment.findUnique({
          where: { id: resolution.assignmentIds[0] },
          include: { shift: true, teamMember: true },
        });

        if (!assignmentToMove) {
          throw new Error("Assignment not found");
        }

        // Check if target shift assignment exists
        const targetExists = await tx.assignment.findUnique({
          where: {
            shiftId_teamMemberId: {
              shiftId: resolution.targetShiftId,
              teamMemberId: assignmentToMove.teamMemberId,
            },
          },
        });

        if (targetExists) {
          throw new Error("Member already assigned to target shift");
        }

        const fromShift = await tx.shift.findUnique({
          where: { id: assignmentToMove.shiftId },
          select: { template: { select: { name: true } } },
        });

        // Delete old assignment and create new one
        const before = { ...assignmentToMove };
        await tx.assignment.delete({
          where: { id: assignmentToMove.id },
        });

        const reassignTarget = await tx.shift.findUnique({
          where: { id: resolution.targetShiftId },
          include: { template: { select: { name: true } } },
        });
        if (!reassignTarget) throw new Error("Shift not found");
        await assertNoCrossTradeOverlap(assignmentToMove.teamMemberId, reassignTarget, {
          excludeShiftIds: [assignmentToMove.shiftId],
        });

        const movedAssignment = await tx.assignment.create({
          data: {
            shiftId: resolution.targetShiftId,
            teamMemberId: assignmentToMove.teamMemberId,
            role: assignmentToMove.role,
            isLead: assignmentToMove.isLead,
            assignmentType: "MANUAL",
          },
          include: { shift: true, teamMember: true },
        });

        // Store audit data for after transaction
        auditData.push({
          action: AuditAction.UPDATE,
          entityType: EntityType.ASSIGNMENT,
          entityId: movedAssignment.id,
          before,
          after: movedAssignment,
        });

        return {
          success: true,
          message: `Moved ${movedAssignment.teamMember.alias} from ${getShiftLabel(fromShift ?? { template: null })} to ${getShiftLabel(reassignTarget)}`,
          resolved: true,
        };

      case "SWAP":
        // Use existing swap endpoint logic
        if (
          !resolution.assignmentIds ||
          resolution.assignmentIds.length !== 2 ||
          !resolution.targetMemberId
        ) {
          throw new Error(
            "Two assignmentIds and targetMemberId required for SWAP",
          );
        }

        // Get assignments
        const [a1, a2] = await Promise.all([
          tx.assignment.findUnique({
            where: { id: resolution.assignmentIds[0] },
            include: { shift: true, teamMember: true },
          }),
          tx.assignment.findUnique({
            where: { id: resolution.assignmentIds[1] },
            include: { shift: true, teamMember: true },
          }),
        ]);

        if (!a1 || !a2) {
          throw new Error("One or both assignments not found");
        }

        // Each member takes the other's shift, which must not overlap their other trades
        await assertNoCrossTradeOverlap(a2.teamMemberId, a1.shift);
        await assertNoCrossTradeOverlap(a1.teamMemberId, a2.shift);

        // Perform swap (delete + create pattern)
        await tx.assignment.deleteMany({
          where: { id: { in: [a1.id, a2.id] } },
        });

        const swappedA1 = await tx.assignment.create({
          data: {
            shiftId: a1.shiftId,
            teamMemberId: a2.teamMemberId,
            role: a1.role,
            isLead: a1.isLead,
            assignmentType: "SWAP",
          },
        });

        const swappedA2 = await tx.assignment.create({
          data: {
            shiftId: a2.shiftId,
            teamMemberId: a1.teamMemberId,
            role: a2.role,
            isLead: a2.isLead,
            assignmentType: "SWAP",
          },
        });

        // Store audit data for after transaction
        auditData.push({
          action: AuditAction.MANUAL_SWAP,
          entityType: EntityType.ASSIGNMENT,
          entityId: swappedA1.id,
          before: { assignment1: a1, assignment2: a2 },
          after: { assignment1: swappedA1, assignment2: swappedA2 },
        });

        return {
          success: true,
          message: `Swapped ${a1.teamMember.alias} and ${a2.teamMember.alias}`,
          resolved: true,
        };

      default:
        throw new Error(
          `Unsupported resolution action: ${resolution.action}`,
        );
    }
  });

  // Create audit logs after transaction commits
  const ipAddress = request.headers.get("x-forwarded-for") || undefined;
  for (const audit of auditData) {
    await createAuditLog({
      ...audit,
      reason: `Conflict resolution: ${conflictId}`,
      ipAddress,
    });
  }

  return createSuccessResponse({
    success: result.success,
    message: result.message,
    resolved: result.resolved,
  });
});
