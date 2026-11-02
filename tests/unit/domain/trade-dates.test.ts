/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ prisma: { environment: { findMany: vi.fn() } } }));
vi.mock("@/lib/db", () => db);

import { assertTradeWithinFestival, findStrandedTrades } from "@/lib/domain/trade-dates";

const festival = { startDate: new Date("2026-06-20"), endDate: new Date("2026-06-24") };

describe("assertTradeWithinFestival", () => {
  it("allows a trade on the same days as the festival", () => {
    expect(() =>
      assertTradeWithinFestival({ startDate: new Date("2026-06-20"), endDate: new Date("2026-06-24") }, festival),
    ).not.toThrow();
  });

  it("compares by calendar day, not by time of day", () => {
    expect(() =>
      assertTradeWithinFestival(
        { startDate: new Date("2026-06-20T00:30:00Z"), endDate: new Date("2026-06-24T23:30:00Z") },
        festival,
      ),
    ).not.toThrow();
  });

  it("throws when the trade starts a day before the festival", () => {
    expect(() =>
      assertTradeWithinFestival({ startDate: new Date("2026-06-19"), endDate: new Date("2026-06-24") }, festival),
    ).toThrow("Start date must not be before the festival starts");
  });

  it("throws when the trade ends a day after the festival", () => {
    expect(() =>
      assertTradeWithinFestival({ startDate: new Date("2026-06-20"), endDate: new Date("2026-06-25") }, festival),
    ).toThrow("End date must not be after the festival ends");
  });
});

describe("findStrandedTrades", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks for trades starting before the first day or ending after the last day, by calendar day", async () => {
    db.prisma.environment.findMany.mockResolvedValue([{ id: "e1", name: "Bar" }]);

    const result = await findStrandedTrades("fest-1", {
      startDate: new Date("2026-06-20T10:00:00Z"),
      endDate: new Date("2026-06-24T10:00:00Z"),
    });

    expect(result).toEqual([{ id: "e1", name: "Bar" }]);
    expect(db.prisma.environment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          festivalId: "fest-1",
          OR: [
            { startDate: { lt: new Date("2026-06-20T00:00:00Z") } },
            { endDate: { gte: new Date("2026-06-25T00:00:00Z") } },
          ],
        },
        select: { id: true, name: true },
      }),
    );
  });
});
