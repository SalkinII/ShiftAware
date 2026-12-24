import { prisma } from "@/lib/db";
import { BadRequestError } from "@/lib/auth/access";
import { ConflictError } from "@/lib/domain/overlap";

type DateRange = { startDate: Date; endDate: Date };

const DAY_MS = 24 * 60 * 60 * 1000;

// Dates are stored as DateTime and sent as day strings, which parse to UTC midnight.
// The UTC date part is the calendar day, whatever time of day a client sends.
function utcDay(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

// A trade lies inside its festival, comparing whole calendar days.
export function assertTradeWithinFestival(trade: DateRange, festival: DateRange): void {
  if (utcDay(trade.startDate) < utcDay(festival.startDate)) {
    throw new BadRequestError("Start date must not be before the festival starts");
  }
  if (utcDay(trade.endDate) > utcDay(festival.endDate)) {
    throw new BadRequestError("End date must not be after the festival ends");
  }
}

// The trades of a festival that would lie outside the given range.
export async function findStrandedTrades(
  festivalId: string,
  range: DateRange,
): Promise<{ id: string; name: string }[]> {
  const firstDay = new Date(utcDay(range.startDate) * DAY_MS);
  const dayAfterLast = new Date((utcDay(range.endDate) + 1) * DAY_MS);
  return prisma.environment.findMany({
    where: {
      festivalId,
      OR: [{ startDate: { lt: firstDay } }, { endDate: { gte: dayAfterLast } }],
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

// Refuses a festival date change that would leave trades outside the new dates.
export async function assertNoStrandedTrades(festivalId: string, range: DateRange): Promise<void> {
  const stranded = await findStrandedTrades(festivalId, range);
  if (stranded.length > 0) {
    throw new ConflictError(`Trades outside the new dates: ${stranded.map((trade) => trade.name).join(", ")}`);
  }
}
