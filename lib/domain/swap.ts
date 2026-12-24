import { prisma } from "@/lib/db";
import { assertNoCrossTradeOverlap } from "@/lib/domain/overlap";
import { lockEnvironmentForBookingWrite } from "@/lib/repositories/environment-lock";
import { SwapRequestRepository } from "@/lib/repositories/swap-request.repository";

const swapRepo = new SwapRequestRepository();

export async function createSwapRequest(fromAssignmentId: string, toShiftId: string) {
  const assignment = await prisma.assignment.findUnique({
    where: { id: fromAssignmentId },
    include: { shift: true },
  });
  if (!assignment) throw new Error("Assignment not found");
  const toShift = await prisma.shift.findUnique({ where: { id: toShiftId } });
  if (!toShift) throw new Error("Target shift not found");
  if (assignment.shift.environmentId !== toShift.environmentId) throw new Error("Cannot swap shifts between different trades");
  const swapRequest = await swapRepo.create({
    requester: { connect: { id: assignment.teamMemberId } },
    fromAssignment: { connect: { id: fromAssignmentId } },
    toShift: { connect: { id: toShiftId } },
  });
  const matchingRequest = await swapRepo.findMatchingRequest(swapRequest.id, assignment.shiftId, toShiftId);
  if (matchingRequest) {
    await swapRepo.executeAutoMatch(swapRequest.id, matchingRequest.id);
  }
  return swapRequest;
}

export async function approveSwapRequest(id: string) {
  const existing = await swapRepo.findById(id);
  if (existing.status === "MATCHED") {
    // Both bookings move within the trade of the target shift; lock it before reading them
    return prisma.$transaction(async (tx) => {
      await lockEnvironmentForBookingWrite(tx, existing.toShift.environmentId);
      let matchId: string;
      let matchedFromAssignmentId: string;
      if (existing.matchedWithId) {
        const matchedWith = await tx.swapRequest.findUnique({
          where: { id: existing.matchedWithId },
          include: { fromAssignment: true },
        });
        if (!matchedWith) throw new Error("Matched swap request not found");
        matchId = existing.matchedWithId;
        matchedFromAssignmentId = matchedWith.fromAssignmentId;
      } else if (existing.matchedBy) {
        matchId = existing.matchedBy.id;
        matchedFromAssignmentId = existing.matchedBy.fromAssignmentId;
      } else {
        throw new Error("MATCHED swap request has no counterpart");
      }
      // Each member takes the other's shift, so each must be free of overlaps in every other trade
      const fromAssignment = await tx.assignment.findUnique({
        where: { id: existing.fromAssignmentId },
        include: { shift: true },
      });
      const matchedFrom = await tx.assignment.findUnique({
        where: { id: matchedFromAssignmentId },
        include: { shift: true },
      });
      const toShift = await tx.shift.findUnique({ where: { id: existing.toShiftId } });
      if (!fromAssignment || !matchedFrom || !toShift) throw new Error("Swap shifts not found");
      await assertNoCrossTradeOverlap(fromAssignment.teamMemberId, toShift, {}, tx);
      await assertNoCrossTradeOverlap(matchedFrom.teamMemberId, fromAssignment.shift, {}, tx);

      await swapRepo.executeApprovedSwap(
        id, matchId, existing.fromAssignmentId, matchedFromAssignmentId,
        existing.toShiftId, fromAssignment.shiftId,
        tx,
      );
      return { swapped: true, fromAssignmentId: existing.fromAssignmentId, toShiftId: existing.toShiftId };
    });
  } else {
    await swapRepo.update(id, { status: "APPROVED" });
    return swapRepo.findById(id);
  }
}

export async function cancelSwapRequest(id: string) {
  await swapRepo.cancelRequest(id);
  return { cancelled: true };
}

export async function declineSwapRequest(id: string) {
  const existing = await swapRepo.findById(id);
  if (existing.status === "PENDING") {
    await swapRepo.delete(id);
    return { declined: true };
  }
  if (existing.status === "MATCHED") {
    const isCanonical = !!existing.matchedWithId;
    const partnerId = existing.matchedWithId ?? existing.matchedBy?.id;
    if (!partnerId) throw new Error("MATCHED swap request has no counterpart");
    await swapRepo.declineMatchedPair(id, partnerId, isCanonical);
    return { declined: true };
  }
  throw new Error("Can only decline PENDING or MATCHED requests");
}
