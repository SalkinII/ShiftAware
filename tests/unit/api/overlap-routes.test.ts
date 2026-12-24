/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Spec section 6, one test per route: a person already holding an overlapping shift in another trade is refused
// with a 409, whichever path writes the assignment. The overlap check itself is the real one; prisma is a stand-in.
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));
const db = vi.hoisted(() => ({
  shift: { findUnique: vi.fn() },
  environmentRegistration: { findUnique: vi.fn(), create: vi.fn() },
  environmentConfig: { findUnique: vi.fn() },
  assignment: { findMany: vi.fn(), findUnique: vi.fn() },
  swapRequest: { findUnique: vi.fn(), findMany: vi.fn() },
  $queryRaw: vi.fn(async () => []),
  $transaction: vi.fn(),
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/domain/event-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/domain/event-status")>()),
  assertEventStatusAllows: vi.fn(async () => undefined),
}));
vi.mock("@/lib/utils/audit", () => ({ createAuditLog: vi.fn(async () => undefined) }));

// Bar's target shift 20:00 to 23:00; Stage has the same person 18:00 to 22:00 the same day.
const barShift = (id: string, start = "2026-07-01T20:00:00Z", end = "2026-07-01T23:00:00Z") => ({
  id,
  environmentId: "env-bar",
  startTime: new Date(start),
  endTime: new Date(end),
  capacity: 2,
  requiredRoles: [],
});
const stageShift = {
  id: "shift-stage-1",
  environmentId: "env-stage",
  startTime: new Date("2026-07-01T18:00:00Z"),
  endTime: new Date("2026-07-01T22:00:00Z"),
  capacity: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  access.requireAccess.mockImplementation(async () => ({
    grants: [],
    accessibleEnvironmentIds: ["env-bar"],
    accessibleFestivalIds: ["fest-1"],
    roleIn: (scope: unknown) => ((scope as { environmentId?: string }).environmentId === "env-bar" ? "envAdmin" : null),
  }));
  // The manual booking runs in a transaction whose client is the same stand-in
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.environmentConfig.findUnique.mockResolvedValue(null);
  db.environmentRegistration.findUnique.mockResolvedValue({ id: "reg-1" });
  // The other-trade assignments of the person: the overlap query filters by teamMemberId; the same-trade list does not
  db.assignment.findMany.mockImplementation(async (args: { where?: { teamMemberId?: string } }) =>
    args.where?.teamMemberId === "m1" ? [{ shift: stageShift }] : [],
  );
});

describe("overlap on the four write paths", () => {
  it("POST /api/assignments refuses a manual assignment that overlaps another trade (409)", async () => {
    db.shift.findUnique.mockResolvedValue(barShift("shift-bar-1"));
    const { POST } = await import("@/app/api/assignments/route");

    const res = await POST(
      new Request("http://localhost/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ environmentId: "env-bar", assignments: [{ shiftId: "shift-bar-1", teamMemberId: "m1" }] }),
      }),
      undefined,
    );

    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).not.toContain("Stage");
  });

  it("POST /api/assignments/swap refuses a swap that puts a person into an overlapping shift (409)", async () => {
    const a1 = { id: "as-1", shiftId: "shift-bar-2", teamMemberId: "m2", role: "TEAM_MEMBER", isLead: false, notes: null, shift: barShift("shift-bar-2") };
    const a2 = { id: "as-2", shiftId: "shift-bar-3", teamMemberId: "m1", role: "TEAM_MEMBER", isLead: false, notes: null, shift: barShift("shift-bar-3", "2026-07-02T10:00:00Z", "2026-07-02T13:00:00Z") };
    db.assignment.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === "as-1" ? a1 : where.id === "as-2" ? a2 : null,
    );
    const { POST } = await import("@/app/api/assignments/swap/route");

    const res = await POST(
      new Request("http://localhost/api/assignments/swap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignment1Id: "as-1", assignment2Id: "as-2" }),
      }),
      undefined,
    );

    expect(res.status).toBe(409);
  });

  it("PUT /api/swap-requests/[id] refuses to accept a matched swap that overlaps another trade (409)", async () => {
    const fromAssignment = { id: "as-1", shiftId: "shift-bar-2", teamMemberId: "m1", shift: barShift("shift-bar-2") };
    const matchedFrom = { id: "as-2", shiftId: "shift-bar-3", teamMemberId: "m2", shift: barShift("shift-bar-3", "2026-07-02T10:00:00Z", "2026-07-02T13:00:00Z") };
    const swaps: Record<string, unknown> = {
      "sr-1": {
        id: "sr-1",
        status: "MATCHED",
        matchedWithId: "sr-2",
        matchedBy: null,
        fromAssignmentId: "as-1",
        toShiftId: "shift-bar-3",
        fromAssignment: { shiftId: "shift-bar-2" },
        toShift: { environmentId: "env-bar" },
      },
      "sr-2": { id: "sr-2", fromAssignmentId: "as-2", fromAssignment: { shiftId: "shift-bar-3" } },
    };
    db.swapRequest.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => swaps[where.id] ?? null);
    db.assignment.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === "as-1" ? fromAssignment : where.id === "as-2" ? matchedFrom : null,
    );
    db.shift.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === "shift-bar-3" ? barShift("shift-bar-3") : null,
    );
    const { PUT } = await import("@/app/api/swap-requests/[id]/route");

    const res = await PUT(
      new Request("http://localhost/api/swap-requests/sr-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "APPROVED" }),
      }),
      { params: Promise.resolve({ id: "sr-1" }) },
    );

    expect(res.status).toBe(409);
  });

  it("POST /api/conflicts/resolve refuses to assign a person into an overlapping shift (409)", async () => {
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
    db.shift.findUnique.mockResolvedValue(barShift("shift-bar-1"));
    const { POST } = await import("@/app/api/conflicts/resolve/route");

    const res = await POST(
      new Request("http://localhost/api/conflicts/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conflictId: "c-1",
          resolution: { action: "ASSIGN", targetMemberId: "m1", targetShiftId: "shift-bar-1" },
        }),
      }),
      undefined,
    );

    expect(res.status).toBe(409);
  });
});
