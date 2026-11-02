/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Booking a pool member onto a shift registers them in the shift's trade in the same transaction.
// The overlap check is the real one; prisma is a stand-in whose transaction client is the same object.
const db = vi.hoisted(() => ({
  shift: { findUnique: vi.fn() },
  environmentRegistration: { findUnique: vi.fn(), create: vi.fn() },
  environmentConfig: { findUnique: vi.fn() },
  assignment: { findMany: vi.fn(), create: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/domain/event-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/domain/event-status")>()),
  assertEventStatusAllows: vi.fn(async () => undefined),
}));

import { createManualAssignment } from "@/lib/domain/allocation";

const barShift = {
  id: "shift-bar-1",
  environmentId: "env-bar",
  startTime: new Date("2026-07-01T20:00:00Z"),
  endTime: new Date("2026-07-01T23:00:00Z"),
  capacity: 2,
};
const stageShift = {
  id: "shift-stage-1",
  environmentId: "env-stage",
  startTime: new Date("2026-07-01T18:00:00Z"),
  endTime: new Date("2026-07-01T22:00:00Z"),
  capacity: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.shift.findUnique.mockResolvedValue(barShift);
  db.environmentConfig.findUnique.mockResolvedValue(null);
  db.assignment.findMany.mockResolvedValue([]);
  db.environmentRegistration.create.mockResolvedValue({ id: "reg-new" });
  db.assignment.create.mockImplementation(async (args: { data: object }) => ({ id: "a1", ...args.data }));
});

describe("createManualAssignment pulls a pool member in", () => {
  it("booking an unregistered member registers them and books the shift", async () => {
    db.environmentRegistration.findUnique.mockResolvedValue(null);

    const result = await createManualAssignment({ shiftId: "shift-bar-1", teamMemberId: "m1" });

    expect(result.registered).toBe(true);
    expect(result.assignment).toMatchObject({ shiftId: "shift-bar-1", teamMemberId: "m1" });
    expect(db.environmentRegistration.create).toHaveBeenCalledWith({
      data: { memberId: "m1", environmentId: "env-bar", status: "REGISTERED" },
    });
    expect(db.assignment.create).toHaveBeenCalledTimes(1);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it("booking a registered member does not create a second registration", async () => {
    db.environmentRegistration.findUnique.mockResolvedValue({ id: "reg-1" });

    const result = await createManualAssignment({ shiftId: "shift-bar-1", teamMemberId: "m1" });

    expect(result.registered).toBe(false);
    expect(db.environmentRegistration.create).not.toHaveBeenCalled();
    expect(db.assignment.create).toHaveBeenCalledTimes(1);
  });

  it("an overlapping booking in another trade is refused and leaves no registration", async () => {
    db.environmentRegistration.findUnique.mockResolvedValue(null);
    db.assignment.findMany.mockResolvedValue([{ shift: stageShift }]);

    await expect(createManualAssignment({ shiftId: "shift-bar-1", teamMemberId: "m1" })).rejects.toThrow(
      /another trade/i,
    );

    expect(db.environmentRegistration.create).not.toHaveBeenCalled();
    expect(db.assignment.create).not.toHaveBeenCalled();
  });
});
