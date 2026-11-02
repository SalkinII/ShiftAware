import { withAccess, requireEnvironmentIdQuery } from "@/lib/api/withAccess";
import { BadRequestError } from "@/lib/auth/access";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createErrorResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
import { AssignmentRepository } from "@/lib/repositories/assignment.repository";
import {
  createManualAssignment,
  deleteAssignment,
  runAllocation,
} from "@/lib/domain/allocation";
import { environmentOfManualBooking, environmentOfAssignment } from "@/lib/domain/route-scopes";

const assignmentRepo = new AssignmentRepository();

export const GET = withAccess("member", (request: Request) => ({ environmentId: requireEnvironmentIdQuery(request) }), async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const environmentId = requireEnvironmentIdQuery(request);
  const teamMemberId = searchParams.get("teamMemberId");

  const where: any = {};
  where.shift = { environmentId };
  if (teamMemberId) {
    where.teamMemberId = teamMemberId;
  }

  const assignments = await assignmentRepo.findAll(where);

  return createSuccessResponse(assignments);
});

export const POST = withAccess("envAdmin", environmentOfManualBooking, async (request: Request) => {
  const body = await request.json();
  const { environmentId, preview, dryRun: dryRunBody, assignments } = body;

  // Manual assignment creation
  if (assignments && Array.isArray(assignments) && assignments.length > 0) {
    const created: any[] = [];
    for (const a of assignments) {
      const result = await createManualAssignment({
        shiftId: a.shiftId,
        teamMemberId: a.teamMemberId,
        role: a.role || "TEAM_MEMBER",
        assignmentType: a.assignmentType || "MANUAL",
      });
      const { assignment, registered, registrationId } = result;
      created.push({ ...assignment, registered });
      if (registered) {
        try {
          await createAuditLog({
            action: AuditAction.CREATE,
            entityType: EntityType.TEAM_MEMBER,
            entityId: registrationId ?? assignment.teamMemberId,
            after: {
              environmentId: assignment.shift.environmentId,
              memberId: assignment.teamMemberId,
              status: "REGISTERED",
            },
            ipAddress: request.headers.get("x-forwarded-for") || undefined,
          });
        } catch (auditError) {
          console.error("Audit log failed:", auditError);
        }
      }
      await createAuditLog({
        action: AuditAction.CREATE,
        entityType: EntityType.ASSIGNMENT,
        entityId: assignment.id,
        after: assignment,
        ipAddress: request.headers.get("x-forwarded-for") || undefined,
      });
    }
    return createSuccessResponse({ assignments: created }, 201);
  }

  // Algorithm run
  const dryRun = !!(preview || dryRunBody);
  const result = await runAllocation(environmentId, dryRun);

  // Only create audit log if not dry-run
  if (!dryRun) {
    await createAuditLog({
      action: AuditAction.ASSIGNMENT_RUN,
      entityType: EntityType.CONFIG,
      entityId: environmentId,
      after: {
        assignmentsCount: result.assignments.length,
        violations: result.violations,
      },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
  }

  return createSuccessResponse(result);
});

// The trade of the assignment named in the query
async function assignmentTrade(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) throw new BadRequestError("Assignment id is required");
  return { environmentId: await environmentOfAssignment(id) };
}

export const DELETE = withAccess("envAdmin", assignmentTrade, async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return createErrorResponse(
      new Error("id is required"),
      "Assignment id is required",
      400,
    );
  }

  await deleteAssignment(id);

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: EntityType.ASSIGNMENT,
    entityId: id,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse({ deleted: true });
});
