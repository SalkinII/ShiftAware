import { withAccess } from "@/lib/api/withAccess";
import { BadRequestError, NotFoundError } from "@/lib/auth/access";
import { environmentOfAssignment, environmentOfShift } from "@/lib/domain/route-scopes";
// app/api/swap-requests/route.ts
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { createSwapRequestSchema } from "@/lib/validations/swap-request";
import { SwapRequestRepository } from "@/lib/repositories/swap-request.repository";
import { createSwapRequest } from "@/lib/domain/swap";

const swapRepo = new SwapRequestRepository();

// Listing needs a trade the session can reach, or a member's own requests; an unfiltered list is refused.
export const GET = withAccess("any", () => "session", async (request: Request, _ctx, access) => {

  const { searchParams } = new URL(request.url);
  const memberId = searchParams.get("memberId");
  const environmentId = searchParams.get("environmentId");
  const status = searchParams.get("status");

  if (!environmentId && !memberId) throw new BadRequestError("environmentId or memberId is required");
  if (environmentId && access.roleIn({ environmentId }) === null) throw new NotFoundError();

  const where: any = {};

  if (memberId) {
    where.requesterId = memberId;
  }

  if (environmentId) {
    where.toShift = { environmentId };
  }

  if (status) {
    where.status = status;
  }

  const requests = await swapRepo.findAll(where);

  return createSuccessResponse(requests);
});

// The trade of a swap request is the trade of the shift it asks for, and the offered assignment must be in it too
async function swapCreateTrade(request: Request) {
  const { fromAssignmentId, toShiftId } = await request.clone().json().catch(() => ({}));
  if (!fromAssignmentId || !toShiftId) throw new BadRequestError("fromAssignmentId and toShiftId are required");
  const environmentId = await environmentOfAssignment(fromAssignmentId);
  if ((await environmentOfShift(toShiftId)) !== environmentId) throw new NotFoundError("Shift not found");
  return { environmentId };
}

export const POST = withAccess("member", swapCreateTrade, async (request: Request) => {

  const body = await request.json();
  const validated = createSwapRequestSchema.parse(body);

  const swapRequest = await createSwapRequest(
    validated.fromAssignmentId,
    validated.toShiftId,
  );

  try {
    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: EntityType.ASSIGNMENT,
      entityId: swapRequest.id,
      after: {
        fromAssignmentId: validated.fromAssignmentId,
        toShiftId: validated.toShiftId,
        status: "PENDING",
      },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
  } catch (auditError) {
    console.error("Audit log failed:", auditError);
  }

  return createSuccessResponse(swapRequest, 201);
});
