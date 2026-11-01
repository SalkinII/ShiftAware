import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  configFindUnique: vi.fn(),
  assignmentFindMany: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    environmentConfig: { findUnique: db.configFindUnique },
    assignment: { findMany: db.assignmentFindMany },
  },
}));

import { assertNoCrossTradeOverlap, ConflictError } from "@/lib/domain/overlap";

const hours = (h: number) => new Date(Date.UTC(2026, 6, 1, h));

// The shift being assigned: 10:00 to 14:00 in the trade "env-a"
const candidate = {
  id: "s-a",
  environmentId: "env-a",
  type: "STATIONARY",
  startTime: hours(10),
  endTime: hours(14),
  capacity: 1,
} as any;

function otherTradeShift(startHour: number, endHour: number, id = "s-b") {
  return { shift: { id, environmentId: "env-b", startTime: hours(startHour), endTime: hours(endHour), type: "STATIONARY" } };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.configFindUnique.mockResolvedValue({ balanceThresholds: { minRestHours: 8 } });
  db.assignmentFindMany.mockResolvedValue([]);
});

describe("assertNoCrossTradeOverlap", () => {
  it("rejects an overlapping shift in another trade with a 409 that names no trade", async () => {
    db.assignmentFindMany.mockResolvedValue([otherTradeShift(12, 16)]);

    const error = await assertNoCrossTradeOverlap("m-1", candidate).catch((e) => e);

    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe("This person already has a shift at that time in another trade");
    expect(error.message).not.toContain("env-b");
  });

  it("rejects a shift that leaves too little rest after a shift in another trade", async () => {
    db.assignmentFindMany.mockResolvedValue([otherTradeShift(0, 4)]);

    await expect(assertNoCrossTradeOverlap("m-1", candidate)).rejects.toBeInstanceOf(ConflictError);
  });

  it("passes a shift that is clear of every shift in another trade", async () => {
    db.assignmentFindMany.mockResolvedValue([otherTradeShift(26, 29)]);

    await expect(assertNoCrossTradeOverlap("m-1", candidate)).resolves.toBeUndefined();
  });

  it("reads the other trades only, and leaves out the shifts named as excluded", async () => {
    await assertNoCrossTradeOverlap("m-1", candidate, { excludeShiftIds: ["s-old"] });

    expect(db.assignmentFindMany).toHaveBeenCalledWith({
      where: {
        teamMemberId: "m-1",
        shift: { environmentId: { not: "env-a" }, id: { notIn: ["s-old"] } },
      },
      select: { shift: true },
    });
  });

  it("uses the rest period set for the shift's own trade", async () => {
    db.configFindUnique.mockResolvedValue({ balanceThresholds: { minRestHours: 2 } });
    db.assignmentFindMany.mockResolvedValue([otherTradeShift(16, 18)]);

    await expect(assertNoCrossTradeOverlap("m-1", candidate)).resolves.toBeUndefined();
    expect(db.configFindUnique).toHaveBeenCalledWith({
      where: { environmentId: "env-a" },
      select: { balanceThresholds: true },
    });
  });
});
