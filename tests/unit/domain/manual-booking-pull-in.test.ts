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
  environment: { findUnique: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: db }));
import { createManualAssignment } from "@/lib/domain/allocation";
import { expectLockedBefore, lockedEnvironments } from "../env-lock-assert";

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
  db.environment.findUnique.mockResolvedValue({ status: "ASSIGNING" });
  db.$queryRaw.mockResolvedValue([]);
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
    expect(result.registrationId).toBe("reg-new");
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
    expect(result.registrationId).toBeNull();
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

  it("a marker shift (capacity 0) is refused and leaves no registration", async () => {
    db.environmentRegistration.findUnique.mockResolvedValue(null);
    db.shift.findUnique.mockResolvedValue({ ...barShift, capacity: 0 });

    await expect(createManualAssignment({ shiftId: "shift-bar-1", teamMemberId: "m1" })).rejects.toThrow(/marker/i);

    expect(db.environmentRegistration.create).not.toHaveBeenCalled();
    expect(db.assignment.create).not.toHaveBeenCalled();
  });

  it("a status that forbids manual assignment is refused and leaves no registration", async () => {
    db.environmentRegistration.findUnique.mockResolvedValue(null);
    db.environment.findUnique.mockResolvedValue({ status: "COMPLETED" });

    await expect(createManualAssignment({ shiftId: "shift-bar-1", teamMemberId: "m1" })).rejects.toThrow(
      /not allowed/i,
    );

    expect(db.environmentRegistration.create).not.toHaveBeenCalled();
    expect(db.assignment.create).not.toHaveBeenCalled();
  });

  it("locks the trade, then the member row, and runs the checks and writes through the transaction client", async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      shift: { findUnique: vi.fn().mockResolvedValue(barShift) },
      environment: { findUnique: vi.fn().mockResolvedValue({ status: "ASSIGNING" }) },
      environmentConfig: { findUnique: vi.fn().mockResolvedValue(null) },
      assignment: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: "a1" }),
      },
      environmentRegistration: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: "reg-new" }),
      },
    };
    db.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));

    await createManualAssignment({ shiftId: "shift-bar-1", teamMemberId: "m1" });

    // Only the shift's trade id is read before the lock; the trade is locked before the member row
    expect(tx.shift.findUnique.mock.calls[0][0]).toEqual({ where: { id: "shift-bar-1" }, select: { environmentId: true } });
    expect(lockedEnvironments(tx.$queryRaw, "booking")).toEqual(["env-bar"]);
    expect(tx.$queryRaw.mock.calls[1][0].join("?")).toBe('SELECT id FROM "TeamMember" WHERE id = ? FOR UPDATE');
    expectLockedBefore(tx.$queryRaw, "booking", "env-bar", [
      tx.environment.findUnique,
      tx.environmentRegistration.findUnique,
      tx.assignment.findMany,
      tx.assignment.create,
    ]);
    expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(tx.shift.findUnique.mock.invocationCallOrder[1]);
    expect(tx.environment.findUnique).toHaveBeenCalled();
    expect(tx.assignment.findMany).toHaveBeenCalled();
    expect(tx.environmentConfig.findUnique).toHaveBeenCalled();
    expect(tx.assignment.create).toHaveBeenCalled();
    for (const outer of [db.environment.findUnique, db.assignment.findMany, db.environmentConfig.findUnique, db.assignment.create]) {
      expect(outer).not.toHaveBeenCalled();
    }
  });
});
