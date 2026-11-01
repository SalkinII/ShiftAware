import type { Shift } from "@prisma/client";
import { prisma } from "@/lib/db";
import { validateShiftOverlap } from "@/lib/algorithm/validator";

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

// A person holds at most one shift at a time, in any trade. The check reads every other trade's
// assignments, whatever the session can see, and names no trade in the refusal.
export async function assertNoCrossTradeOverlap(
  memberId: string,
  shift: Shift,
  options: { excludeShiftIds?: string[] } = {},
): Promise<void> {
  const config = await prisma.environmentConfig.findUnique({
    where: { environmentId: shift.environmentId },
    select: { balanceThresholds: true },
  });
  const minRestHours = (config?.balanceThresholds as { minRestHours?: number } | null)?.minRestHours ?? 8;

  const otherTrades = await prisma.assignment.findMany({
    where: {
      teamMemberId: memberId,
      shift: {
        environmentId: { not: shift.environmentId },
        ...(options.excludeShiftIds ? { id: { notIn: options.excludeShiftIds } } : {}),
      },
    },
    select: { shift: true },
  });

  for (const { shift: existing } of otherTrades) {
    if (validateShiftOverlap(shift, existing, minRestHours * 3600000)) {
      throw new ConflictError("This person already has a shift at that time in another trade");
    }
  }
}
