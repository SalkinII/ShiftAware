import { withAccess } from "@/lib/api/withAccess";
import { environmentOfSwapRequest } from "@/lib/domain/route-scopes";
// app/api/swap-requests/[id]/route.ts
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { updateSwapRequestSchema } from "@/lib/validations/swap-request";
import { SwapRequestRepository } from "@/lib/repositories/swap-request.repository";
import {
  approveSwapRequest,
  cancelSwapRequest,
  declineSwapRequest,
} from "@/lib/domain/swap";

const swapRepo = new SwapRequestRepository();

// The trade of a swap request is the trade of the shift it asks for
async function swapRequestTrade(_request: Request, ctx: { params: Promise<Record<string, string>> }) {
  return { environmentId: await environmentOfSwapRequest((await ctx.params).id) };
}

export const GET = withAccess("member", swapRequestTrade, async (request: Request,
  { params }: { params: Promise<{ id: string }> }) => {

  const { id } = await params;

  const swapRequest = await swapRepo.findById(id);

  return createSuccessResponse(swapRequest);
});

// Approving and declining belong to the trade's administrator
export const PUT = withAccess("envAdmin", swapRequestTrade, async (request: Request,
  { params }: { params: Promise<{ id: string }> }) => {

  const { id } = await params;

  const body = await request.json();
  const validated = updateSwapRequestSchema.parse(body);

  let updated;
  if (validated.status === "APPROVED") {
    updated = await approveSwapRequest(id);
  } else if (validated.status === "DECLINED") {
    updated = await declineSwapRequest(id);
  } else {
    updated = await swapRepo.update(id, { status: validated.status as any });
  }

  try {
    await createAuditLog({
      action: AuditAction.MANUAL_SWAP,
      entityType: EntityType.ASSIGNMENT,
      entityId: id,
      after: { status: validated.status },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
  } catch (auditError) {
    console.error("Audit log failed:", auditError);
  }

  return createSuccessResponse(updated);
});

export const DELETE = withAccess("member", swapRequestTrade, async (request: Request,
  { params }: { params: Promise<{ id: string }> }) => {

  const { id } = await params;

  const result = await cancelSwapRequest(id);

  try {
    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: EntityType.ASSIGNMENT,
      entityId: id,
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
  } catch (auditError) {
    console.error("Audit log failed:", auditError);
  }

  return createSuccessResponse(result);
});
