import type { Prisma, Shift } from "@prisma/client";
import { prisma } from "@/lib/db";
import { validateShiftOverlap } from "@/lib/algorithm/validator";
import { resolveShiftLimits } from "@/lib/domain/shift-limits";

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
  client: Prisma.TransactionClient = prisma,
): Promise<void> {
  const config = await client.environmentConfig.findUnique({
    where: { environmentId: shift.environmentId },
    select: { balanceThresholds: true },
  });
  const { minRestHours } = resolveShiftLimits(config);

  const otherTrades = await client.assignment.findMany({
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
