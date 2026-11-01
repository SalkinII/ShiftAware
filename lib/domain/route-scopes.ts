import { prisma } from "@/lib/db";
import { BadRequestError, NotFoundError } from "@/lib/auth/access";

// Scope resolvers for routes whose trade is only reachable through a shift, assignment or swap request.
// A missing id is a 404, so the existence of another trade's record is not revealed.

export async function environmentOfShift(shiftId: string): Promise<string> {
  const shift = await prisma.shift.findUnique({ where: { id: shiftId }, select: { environmentId: true } });
  if (!shift) throw new NotFoundError("Shift not found");
  return shift.environmentId;
}

export async function environmentOfAssignment(assignmentId: string): Promise<string> {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { shift: { select: { environmentId: true } } },
  });
  if (!assignment) throw new NotFoundError("Assignment not found");
  return assignment.shift.environmentId;
}

export async function environmentOfSwapRequest(swapRequestId: string): Promise<string> {
  const swapRequest = await prisma.swapRequest.findUnique({
    where: { id: swapRequestId },
    select: { toShift: { select: { environmentId: true } } },
  });
  if (!swapRequest) throw new NotFoundError("Swap request not found");
  return swapRequest.toShift.environmentId;
}

async function environmentOfMarker(markerId: string): Promise<string> {
  const marker = await prisma.planMarker.findUnique({ where: { id: markerId }, select: { environmentId: true } });
  if (!marker) throw new NotFoundError("Marker not found");
  return marker.environmentId;
}

async function environmentOfScheduledShift(scheduledShiftId: string): Promise<string> {
  const scheduled = await prisma.scheduledShift.findUnique({
    where: { id: scheduledShiftId },
    select: { environmentId: true },
  });
  if (!scheduled) throw new NotFoundError("Scheduled shift not found");
  return scheduled.environmentId;
}

// The trade named by a body's environmentId, required.
export async function environmentFromBody(request: Request): Promise<{ environmentId: string }> {
  const body = await request.clone().json().catch(() => ({}));
  if (typeof body.environmentId !== "string") throw new BadRequestError("environmentId is required");
  return { environmentId: body.environmentId };
}

// The trade a manual booking acts on: the single trade of the listed shifts, never the body's environmentId.
// Without a shift list (an allocation run) it is the trade named by the body.
export async function environmentOfManualBooking(request: Request): Promise<{ environmentId: string }> {
  const body = await request.clone().json().catch(() => ({}));
  const assignments = body?.assignments;
  if (!Array.isArray(assignments) || assignments.length === 0) return environmentFromBody(request);
  const environmentIds = new Set<string>();
  for (const a of assignments) {
    if (typeof a?.shiftId !== "string") throw new BadRequestError("shiftId is required");
    environmentIds.add(await environmentOfShift(a.shiftId));
  }
  if (environmentIds.size > 1) throw new BadRequestError("All shifts must belong to one trade");
  return { environmentId: [...environmentIds][0] };
}

// Path resolvers for routes addressed by a shift, a marker or a scheduled shift.
export async function byShiftPath(_request: Request, ctx: { params: Promise<Record<string, string>> }) {
  return { environmentId: await environmentOfShift((await ctx.params).id) };
}

export async function byMarkerPath(_request: Request, ctx: { params: Promise<Record<string, string>> }) {
  return { environmentId: await environmentOfMarker((await ctx.params).id) };
}

export async function byScheduledShiftPath(_request: Request, ctx: { params: Promise<Record<string, string>> }) {
  return { environmentId: await environmentOfScheduledShift((await ctx.params).scheduledId) };
}

// The trade a conflict resolution acts on: the target shift, else the assignments it names.
// Every assignment it names must belong to that same trade.
export async function environmentOfResolution(resolution: {
  targetShiftId?: string;
  assignmentIds?: string[];
}): Promise<string> {
  if (resolution.targetShiftId) return environmentOfShift(resolution.targetShiftId);
  const [first, ...rest] = resolution.assignmentIds ?? [];
  if (!first) throw new BadRequestError("resolution names no shift or assignment");
  const environmentId = await environmentOfAssignment(first);
  for (const assignmentId of rest) {
    if ((await environmentOfAssignment(assignmentId)) !== environmentId) throw new NotFoundError("Assignment not found");
  }
  return environmentId;
}
