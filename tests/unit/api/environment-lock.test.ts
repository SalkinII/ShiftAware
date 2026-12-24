/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { expectLockedBefore, lockedEnvironments } from "../env-lock-assert";

// Every writer of a trade's bookings, and the status transition, takes the lock on the trade's
// Environment row inside its transaction before it reads or writes the bookings or the trade.
// prisma is a stand-in whose transaction client is the same object, so call order is comparable.
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));
const db = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  environment: { findUnique: vi.fn(), update: vi.fn() },
  environmentConfig: { findUnique: vi.fn() },
  shift: { findUnique: vi.fn(), delete: vi.fn() },
  shiftPreference: { deleteMany: vi.fn() },
  shiftRole: { deleteMany: vi.fn() },
  assignment: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  swapRequest: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  auditLog: { findUnique: vi.fn(), count: vi.fn(), create: vi.fn() },
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/utils/audit", () => ({ createAuditLog: vi.fn(async () => undefined) }));

const shift = (id: string, day: number) => ({
  id,
  environmentId: "env-bar",
  startTime: new Date(Date.UTC(2026, 6, day, 10)),
  endTime: new Date(Date.UTC(2026, 6, day, 13)),
  capacity: 2,
  requiredRoles: [],
  template: null,
});
const booking = (id: string, shiftId: string, day: number, teamMemberId: string) => ({
  id,
  shiftId,
  teamMemberId,
  role: "TEAM_MEMBER",
  isLead: false,
  notes: null,
  shift: shift(shiftId, day),
  teamMember: { id: teamMemberId, alias: teamMemberId.toUpperCase() },
});
const bookings: Record<string, ReturnType<typeof booking>> = {
  "as-1": booking("as-1", "s-1", 1, "m1"),
  "as-2": booking("as-2", "s-2", 2, "m2"),
};

const json = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  access.requireAccess.mockResolvedValue({ roleIn: () => "global" });
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.$queryRaw.mockResolvedValue([]);
  db.environment.findUnique.mockResolvedValue({ id: "env-bar", status: "ASSIGNING", shifts: [{ id: "s-1" }], config: null });
  db.environment.update.mockImplementation(async ({ data }: { data: object }) => ({ id: "env-bar", ...data, config: null }));
  db.environmentConfig.findUnique.mockResolvedValue(null);
  db.shift.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    where.id === "s-1" ? { ...shift("s-1", 1), assignments: [], preferences: [] } : where.id === "s-2" ? shift("s-2", 2) : null,
  );
  db.assignment.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
    where.id ? (bookings[where.id] ?? null) : null,
  );
  db.assignment.findMany.mockResolvedValue([]);
  db.assignment.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "new", ...data, teamMember: { alias: "X" } }));
  db.assignment.delete.mockResolvedValue({ id: "as-1" });
  db.assignment.deleteMany.mockResolvedValue({ count: 1 });
  db.assignment.update.mockResolvedValue({});
  db.swapRequest.findMany.mockResolvedValue([]);
  db.swapRequest.updateMany.mockResolvedValue({ count: 0 });
  db.swapRequest.deleteMany.mockResolvedValue({ count: 0 });
  db.shift.delete.mockResolvedValue({});
  db.shiftPreference.deleteMany.mockResolvedValue({ count: 0 });
  db.shiftRole.deleteMany.mockResolvedValue({ count: 0 });
  db.auditLog.count.mockResolvedValue(0);
  db.auditLog.create.mockResolvedValue({});
});

describe("booking writers lock the trade first", () => {
  it("deleting a booking locks the trade before reading or deleting it", async () => {
    const { deleteAssignment } = await import("@/lib/domain/allocation");
    db.assignment.findUnique.mockClear();

    await deleteAssignment("as-1");

    // The first lookup only finds the trade to lock
    expect(db.assignment.findUnique.mock.calls[0][0]).toMatchObject({ select: { shift: { select: { environmentId: true } } } });
    const [, ...bookingReads] = db.assignment.findUnique.mock.invocationCallOrder;
    expect(bookingReads.length).toBeGreaterThan(0);
    for (const order of bookingReads) expect(order).toBeGreaterThan(db.$queryRaw.mock.invocationCallOrder[0]);
    expectLockedBefore(db.$queryRaw, "booking", "env-bar", [
      db.environment.findUnique,
      db.swapRequest.findMany,
      db.assignment.delete,
    ]);
  });

  it("swapping two bookings locks the trade before reading or writing them", async () => {
    const { swapAssignments } = await import("@/lib/domain/allocation");

    await swapAssignments("as-1", "as-2");

    expectLockedBefore(db.$queryRaw, "booking", "env-bar", [
      db.environment.findUnique,
      db.assignment.findMany,
      db.assignment.deleteMany,
      db.assignment.create,
    ]);
    const lookups = db.assignment.findUnique.mock.calls.filter(([args]: any[]) => !args.select);
    expect(lookups).toHaveLength(2);
    const lockOrder = db.$queryRaw.mock.invocationCallOrder[0];
    db.assignment.findUnique.mock.calls.forEach(([args]: any[], i: number) => {
      if (!args.select) expect(db.assignment.findUnique.mock.invocationCallOrder[i]).toBeGreaterThan(lockOrder);
    });
  });

  it("a conflict resolution locks the trade before it reads or writes a booking", async () => {
    const { POST } = await import("@/app/api/conflicts/resolve/route");

    const res = await POST(
      new Request(
        "http://localhost/api/conflicts/resolve",
        json({ conflictId: "c-1", resolution: { action: "UNASSIGN", assignmentIds: ["as-1"] } }),
      ),
      undefined,
    );

    expect(res.status).toBe(200);
    expectLockedBefore(db.$queryRaw, "booking", "env-bar", [db.assignment.findMany, db.assignment.deleteMany]);
  });

  it("accepting a matched swap locks the trade before it reads or moves the bookings", async () => {
    db.swapRequest.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      ({
        "sr-1": {
          id: "sr-1",
          status: "MATCHED",
          matchedWithId: "sr-2",
          matchedBy: null,
          fromAssignmentId: "as-1",
          toShiftId: "s-2",
          fromAssignment: { shiftId: "s-1", shift: shift("s-1", 1) },
          toShift: { environmentId: "env-bar" },
        },
        "sr-2": { id: "sr-2", fromAssignmentId: "as-2", fromAssignment: { shiftId: "s-2" } },
      })[where.id] ?? null,
    );
    const { approveSwapRequest } = await import("@/lib/domain/swap");

    await approveSwapRequest("sr-1");

    expectLockedBefore(db.$queryRaw, "booking", "env-bar", [
      db.assignment.findUnique,
      db.assignment.findMany,
      db.assignment.update,
      db.swapRequest.deleteMany,
    ]);
  });

  it("the shift cleanup locks the trade before it reads or deletes the shift's bookings", async () => {
    const { DELETE } = await import("@/app/api/shifts/[id]/cleanup/route");

    const res = await DELETE(new Request("http://localhost/api/shifts/s-1/cleanup", { method: "DELETE" }), {
      params: Promise.resolve({ id: "s-1" }),
    });

    expect(res.status).toBe(200);
    const fullRead = db.shift.findUnique.mock.calls.findIndex(([args]: any[]) => args.include);
    expect(db.shift.findUnique.mock.invocationCallOrder[fullRead]).toBeGreaterThan(db.$queryRaw.mock.invocationCallOrder[0]);
    expectLockedBefore(db.$queryRaw, "booking", "env-bar", [db.assignment.deleteMany, db.shift.delete]);
  });

  it("rolling back a booking creation locks the trade before deleting the booking", async () => {
    db.auditLog.findUnique.mockResolvedValue({
      id: "log-1",
      userId: "u-1",
      action: "CREATE",
      entityType: "ASSIGNMENT",
      entityId: "as-1",
      before: null,
      after: null,
      reason: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    const { POST } = await import("@/app/api/audit/rollback/route");

    const res = await POST(new Request("http://localhost/api/audit/rollback", json({ auditLogId: "log-1" })), {
      params: Promise.resolve({}),
    });

    expect(res.status).toBe(200);
    expectLockedBefore(db.$queryRaw, "booking", "env-bar", [db.assignment.delete, db.auditLog.create]);
  });
});

describe("the status transition locks the trade first", () => {
  it("takes the row lock before it reads or changes the status", async () => {
    const { POST } = await import("@/app/api/environments/[id]/transition/route");

    const res = await POST(
      new Request("http://localhost/api/environments/env-bar/transition", json({ targetStatus: "FINALIZED" })),
      { params: Promise.resolve({ id: "env-bar" }) },
    );

    expect(res.status).toBe(200);
    expect(lockedEnvironments(db.$queryRaw, "row")).toEqual(["env-bar"]);
    expectLockedBefore(db.$queryRaw, "row", "env-bar", [db.environment.findUnique, db.environment.update]);
  });
});
