/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// The real optimizer runs on an in-memory trade; prisma is mocked, and a commit's transaction client is the same mock.
type Pref = { teamMemberId: string; shiftId: string; wantLevel: string };
type Booking = { teamMemberId: string; shiftId: string; role?: string };
type Fixture = {
  status: string;
  memberIds: string[];
  shifts: { id: string; day: number; capacity: number; templateId?: string; requiredRoles?: { role: string; count: number }[] }[];
  preferences: Pref[];
  bookings: Booking[];
  attributes: Record<string, Record<string, string>>;
  config: Record<string, unknown>;
  reverse: boolean;
};

const state = vi.hoisted(() => ({ fixture: null as unknown as Fixture }));

function order<T>(items: T[]): T[] {
  return state.fixture.reverse ? [...items].reverse() : items;
}

function shiftRow(s: Fixture["shifts"][number]) {
  const start = new Date(Date.UTC(2026, 6, s.day, 8));
  const end = new Date(Date.UTC(2026, 6, s.day, 12));
  return {
    id: s.id,
    environmentId: "env-1",
    startTime: start,
    endTime: end,
    capacity: s.capacity,
    templateId: s.templateId ?? null,
    requiredRoles: order(s.requiredRoles ?? []),
    preferences: [],
    assignments: order(
      state.fixture.bookings
        .filter((b) => b.shiftId === s.id)
        .map((b) => ({ ...b, role: b.role ?? "TEAM_MEMBER" })),
    ),
    template: null,
    environment: { id: "env-1", startDate: start, endDate: end },
  };
}

function memberRow(id: string) {
  return {
    id,
    alias: id.toUpperCase(),
    preferences: order(state.fixture.preferences.filter((p) => p.teamMemberId === id)),
    assignments: [],
  };
}

const db = vi.hoisted(() => ({}) as any);

vi.mock("@/lib/db", () => {
  Object.assign(db, {
    environment: {
      findUnique: vi.fn(async () => ({ status: state.fixture.status })),
    },
    environmentConfig: {
      findUnique: vi.fn(async () => state.fixture.config),
    },
    environmentRegistration: {
      findMany: vi.fn(async (args: any) => {
        const scoped: string[] | undefined = args?.where?.memberId?.in;
        const ids = state.fixture.memberIds.filter((id) => !scoped || scoped.includes(id));
        return order(ids.map((id) => ({ member: memberRow(id) })));
      }),
    },
    shift: {
      findMany: vi.fn(async () => order(state.fixture.shifts.map(shiftRow))),
    },
    teamMemberAttribute: {
      findMany: vi.fn(async (args: any) => {
        const ids: string[] = args.where.memberId.in;
        return order(
          ids.flatMap((memberId) =>
            Object.entries(state.fixture.attributes[memberId] ?? {}).map(([name, value]) => ({
              memberId,
              value: JSON.stringify(value),
              definition: { name },
            })),
          ),
        );
      }),
    },
    assignment: {
      findMany: vi.fn(async () => []),
      deleteMany: vi.fn(),
      create: vi.fn(),
    },
    attributeDefinition: { findMany: vi.fn(async () => []) },
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(async (fn: any) => fn(db)),
  });
  return { prisma: db };
});

vi.mock("@/lib/repositories/assignment.repository", () => ({
  AssignmentRepository: class {},
}));

import { runAllocation, type AllocationPreview } from "@/lib/domain/allocation";
import { BadRequestError } from "@/lib/auth/access";
import { ConflictError } from "@/lib/domain/overlap";
import { StatusGuardError } from "@/lib/domain/event-status";
import { Prisma } from "@prisma/client";
import { expectLockedBefore, lockedEnvironments } from "../env-lock-assert";

const tx = { assignment: db.assignment };

function baseFixture(): Fixture {
  return {
    status: "ASSIGNING",
    memberIds: ["m1", "m2", "m3", "m4"],
    shifts: [
      { id: "s1", day: 1, capacity: 1 },
      { id: "s2", day: 2, capacity: 2 },
      { id: "s3", day: 3, capacity: 1 },
    ],
    preferences: [
      { teamMemberId: "m1", shiftId: "s1", wantLevel: "WANT" },
      { teamMemberId: "m2", shiftId: "s1", wantLevel: "WANT" },
      { teamMemberId: "m2", shiftId: "s3", wantLevel: "WANT" },
      { teamMemberId: "m3", shiftId: "s2", wantLevel: "WANT" },
      { teamMemberId: "m4", shiftId: "s3", wantLevel: "WANT" },
    ],
    bookings: [],
    attributes: {},
    config: { minShiftsPerPerson: 0, balanceThresholds: { minRestHours: 0 }, allocationRules: [] as unknown[] },
    reverse: false,
  };
}

const pairs = (list: { teamMemberId: string; shiftId: string }[]) =>
  list.map((a) => `${a.teamMemberId}:${a.shiftId}`).sort();

beforeEach(() => {
  vi.clearAllMocks();
  state.fixture = baseFixture();
  tx.assignment.deleteMany.mockResolvedValue({ count: 0 });
  db.$transaction.mockImplementation(async (fn: any) => fn(db));
  tx.assignment.create.mockImplementation(async (args: any) => ({ id: "a", ...args.data }));
});

async function preview(options: { scope?: { memberIds: string[] }; seed?: number } = {}) {
  return (await runAllocation("env-1", { dryRun: true, ...options })) as AllocationPreview;
}

describe("runAllocation preview", () => {
  it("returns a seed and a 64-character input hash and writes nothing", async () => {
    const result = await preview();

    expect(result.dryRun).toBe(true);
    expect(Number.isInteger(result.seed)).toBe(true);
    expect(result.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.assignments.length).toBeGreaterThan(0);
    expect(tx.assignment.deleteMany).not.toHaveBeenCalled();
    expect(tx.assignment.create).not.toHaveBeenCalled();
  });

  it("gives the same result and hash when the loaded rows arrive in another order", async () => {
    const first = await preview({ seed: 1234 });
    state.fixture.reverse = true;
    const second = await preview({ seed: 1234 });

    expect(second.inputHash).toBe(first.inputHash);
    expect(second.assignments).toEqual(first.assignments);
  });

  it("runs and hashes like the default weights when the stored weights are an empty object", async () => {
    state.fixture.config.algorithmWeights = {};
    const stored = await preview({ seed: 1234 });
    state.fixture.config.algorithmWeights = { preferenceMatch: 0.7, workloadFairness: 0.3 };
    const explicit = await preview({ seed: 1234 });

    expect(stored.assignments).toEqual(explicit.assignments);
    expect(stored.inputHash).toBe(explicit.inputHash);
  });

  it("does not book a shift that a member outside the scope already fills", async () => {
    state.fixture.bookings = [{ teamMemberId: "m4", shiftId: "s1" }];

    const result = await preview({ scope: { memberIds: ["m1", "m2"] } });

    expect(result.assignments.filter((a) => a.shiftId === "s1")).toEqual([]);
    expect(result.shiftCoverage.s1).toEqual({ assigned: 1, capacity: 1 });
  });
});

describe("runAllocation with bookings outside the scope", () => {
  it("does not add a second shift lead when an outside member holds the lead", async () => {
    state.fixture.shifts = [
      { id: "s1", day: 1, capacity: 2, requiredRoles: [{ role: "TEAM_MEMBER", count: 1 }, { role: "SHIFT_LEAD", count: 1 }] },
    ];
    state.fixture.preferences = [{ teamMemberId: "m1", shiftId: "s1", wantLevel: "WANT" }];
    state.fixture.bookings = [{ teamMemberId: "m4", shiftId: "s1", role: "SHIFT_LEAD" }];

    const result = await preview({ scope: { memberIds: ["m1"] } });

    expect(result.assignments).toEqual([{ shiftId: "s1", teamMemberId: "m1", role: "TEAM_MEMBER" }]);
  });

  it("counts an outside holder toward a REQUIRE_ONE balance rule", async () => {
    state.fixture.shifts = [{ id: "s1", day: 1, capacity: 2, templateId: "t1" }];
    state.fixture.preferences = [{ teamMemberId: "m1", shiftId: "s1", wantLevel: "DONT_WANT" }];
    state.fixture.bookings = [{ teamMemberId: "m4", shiftId: "s1" }];
    state.fixture.attributes = { m1: { lang: "de" }, m4: { lang: "de" } };
    state.fixture.config.allocationRules = [
      { id: "r1", ruleKind: "BALANCE", shiftType: "t1", attribute: "lang", operator: "EQUALS", value: "de", balanceMode: "REQUIRE_ONE" },
    ];

    const result = await preview({ scope: { memberIds: ["m1", "m2"] } });

    // m4 already meets the rule, so no reservation forces the unwilling m1 onto the shift
    expect(result.assignments).toEqual([{ shiftId: "s1", teamMemberId: "m2", role: "TEAM_MEMBER" }]);
    expect(result.violations.filter((v) => v.kind === "balance_rule")).toEqual([]);
  });

  it("hashes the roles and attributes of outside holders", async () => {
    state.fixture.bookings = [{ teamMemberId: "m4", shiftId: "s1" }];
    state.fixture.attributes = { m4: { lang: "de" } };
    const scope = { memberIds: ["m1", "m2"] };
    const base = (await preview({ scope })).inputHash;

    state.fixture.attributes = { m4: { lang: "en" } };
    const attrChanged = (await preview({ scope })).inputHash;
    state.fixture.attributes = { m4: { lang: "de" } };
    state.fixture.bookings = [{ teamMemberId: "m4", shiftId: "s1", role: "SHIFT_LEAD" }];
    const roleChanged = (await preview({ scope })).inputHash;

    expect(attrChanged).not.toBe(base);
    expect(roleChanged).not.toBe(base);
  });
});

describe("runAllocation preferences", () => {
  it("spends the top-10 WANT slice on this trade's shifts only", async () => {
    state.fixture.memberIds = ["m1"];
    state.fixture.shifts = [
      { id: "s0", day: 1, capacity: 1 },
      { id: "s3", day: 3, capacity: 1 },
    ];
    // Twelve WANTs in another trade, sorting before the one in this trade
    state.fixture.preferences = [
      ...Array.from({ length: 12 }, (_, i) => ({
        teamMemberId: "m1",
        shiftId: `a${String(i).padStart(2, "0")}`,
        wantLevel: "WANT",
      })),
      { teamMemberId: "m1", shiftId: "s3", wantLevel: "WANT" },
    ];
    state.fixture.config.balanceThresholds = { minRestHours: 0, maxShiftsPerPerson: 1 };

    const result = await preview();

    // Phase 1 gives m1 the wanted s3; without the filter Phase 2 would fill s0 first and hit the max
    expect(result.assignments).toEqual([{ shiftId: "s3", teamMemberId: "m1", role: "TEAM_MEMBER" }]);
  });

  it("does not spend the top-10 WANT slice on capacity-0 marker shifts", async () => {
    state.fixture.memberIds = ["m1"];
    // Ten marker shifts in this trade whose ids sort before the wanted assignable shift
    const markers = Array.from({ length: 10 }, (_, i) => ({ id: `k${i}`, day: 2, capacity: 0 }));
    state.fixture.shifts = [{ id: "s0", day: 1, capacity: 1 }, ...markers, { id: "s3", day: 3, capacity: 1 }];
    state.fixture.preferences = [
      ...markers.map((m) => ({ teamMemberId: "m1", shiftId: m.id, wantLevel: "WANT" })),
      { teamMemberId: "m1", shiftId: "s3", wantLevel: "WANT" },
    ];
    state.fixture.config.balanceThresholds = { minRestHours: 0, maxShiftsPerPerson: 1 };

    const result = await preview();

    // Phase 1 gives m1 the wanted s3; without the filter Phase 2 would fill s0 first and hit the max
    expect(result.assignments).toEqual([{ shiftId: "s3", teamMemberId: "m1", role: "TEAM_MEMBER" }]);
  });
});

describe("runAllocation commit", () => {
  it("runs the whole commit in one serializable transaction", async () => {
    const p = await preview();

    await runAllocation("env-1", { dryRun: false, seed: p.seed, inputHash: p.inputHash });

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.$transaction.mock.calls[0][1]).toMatchObject({
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  });

  it.each([
    ["Prisma P2034", new Prisma.PrismaClientKnownRequestError("Transaction failed due to a write conflict", { code: "P2034", clientVersion: "test" })],
    ["Postgres 40001", Object.assign(new Error("could not serialize access"), { code: "40001" })],
  ])("maps a serialization failure (%s) to the stale-preview conflict", async (_name, failure) => {
    const p = await preview();
    db.$transaction.mockRejectedValueOnce(failure);

    const commit = runAllocation("env-1", { dryRun: false, seed: p.seed, inputHash: p.inputHash });

    await expect(commit).rejects.toBeInstanceOf(ConflictError);
    await expect(commit).rejects.toThrow("Data changed since preview, preview again");
  });

  it("reads nothing when the seed or hash is missing", async () => {
    await expect(runAllocation("env-1", { dryRun: false })).rejects.toBeInstanceOf(BadRequestError);
    expect(db.environment.findUnique).not.toHaveBeenCalled();
    expect(db.shift.findMany).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("creates exactly the previewed pairs when seed and hash match", async () => {
    const p = await preview();

    await runAllocation("env-1", { dryRun: false, seed: p.seed, inputHash: p.inputHash });

    const created = tx.assignment.create.mock.calls.map(([args]: any) => args.data);
    expect(pairs(created)).toEqual(pairs(p.assignments));
    expect(tx.assignment.deleteMany).toHaveBeenCalledWith({ where: { shift: { environmentId: "env-1" } } });
  });

  it("refuses with a conflict when a preference changed since the preview", async () => {
    const p = await preview();
    state.fixture.preferences[0] = { teamMemberId: "m1", shiftId: "s2", wantLevel: "WANT" };

    const commit = runAllocation("env-1", { dryRun: false, seed: p.seed, inputHash: p.inputHash });

    await expect(commit).rejects.toBeInstanceOf(ConflictError);
    await expect(commit).rejects.toThrow("Data changed since preview, preview again");
    expect(tx.assignment.deleteMany).not.toHaveBeenCalled();
    expect(tx.assignment.create).not.toHaveBeenCalled();
  });

  it("refuses a commit without a seed", async () => {
    const p = await preview();

    await expect(
      runAllocation("env-1", { dryRun: false, inputHash: p.inputHash }),
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(tx.assignment.deleteMany).not.toHaveBeenCalled();
  });

  it("replaces only the scoped members' trade assignments", async () => {
    const scope = { memberIds: ["m1", "m2"] };
    const p = await preview({ scope });

    await runAllocation("env-1", { dryRun: false, scope, seed: p.seed, inputHash: p.inputHash });

    expect(tx.assignment.deleteMany).toHaveBeenCalledWith({
      where: { shift: { environmentId: "env-1" }, teamMemberId: { in: ["m1", "m2"] } },
    });
    const created = tx.assignment.create.mock.calls.map(([args]: any) => args.data);
    expect(created.every((a: Booking) => scope.memberIds.includes(a.teamMemberId))).toBe(true);
  });

  it("locks the trade's Environment row before the status check, the load and the writes", async () => {
    const p = await preview();
    expect(db.$queryRaw).not.toHaveBeenCalled();
    vi.clearAllMocks();
    db.$transaction.mockImplementation(async (fn: any) => fn(db));
    tx.assignment.create.mockImplementation(async (args: any) => ({ id: "a", ...args.data }));

    await runAllocation("env-1", { dryRun: false, seed: p.seed, inputHash: p.inputHash });

    expect(lockedEnvironments(db.$queryRaw, "row")).toEqual(["env-1"]);
    expectLockedBefore(db.$queryRaw, "row", "env-1", [
      db.environment.findUnique,
      db.environmentConfig.findUnique,
      db.shift.findMany,
      db.assignment.findMany,
      tx.assignment.deleteMany,
      tx.assignment.create,
    ]);
  });

  it("does not leave a shift underfilled because of the bookings of an unregistered member in the scope", async () => {
    // m5 holds the only slot on s1 but is not registered in the trade; the scope names m5, so the
    // commit deletes that booking, and the run must not treat it as held
    state.fixture.bookings = [{ teamMemberId: "m5", shiftId: "s1" }];
    const scope = { memberIds: ["m1", "m5"] };
    const p = await preview({ scope });

    expect(p.shiftCoverage.s1).toEqual({ assigned: 1, capacity: 1 });
    await runAllocation("env-1", { dryRun: false, scope, seed: p.seed, inputHash: p.inputHash });

    expect(tx.assignment.deleteMany).toHaveBeenCalledWith({
      where: { shift: { environmentId: "env-1" }, teamMemberId: { in: ["m1", "m5"] } },
    });
    const created = tx.assignment.create.mock.calls.map(([args]: any) => args.data);
    expect(pairs(created)).toContain("m1:s1");
  });

  it("refuses while the trade is finalized and writes nothing", async () => {
    const p = await preview();
    state.fixture.status = "FINALIZED";

    await expect(
      runAllocation("env-1", { dryRun: false, seed: p.seed, inputHash: p.inputHash }),
    ).rejects.toBeInstanceOf(StatusGuardError);
    expect(tx.assignment.deleteMany).not.toHaveBeenCalled();
    expect(tx.assignment.create).not.toHaveBeenCalled();
  });
});
