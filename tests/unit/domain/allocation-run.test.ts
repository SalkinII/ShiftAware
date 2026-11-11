/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// The real optimizer runs on an in-memory trade; prisma and the repositories are mocked.
type Pref = { teamMemberId: string; shiftId: string; wantLevel: string };
type Booking = { teamMemberId: string; shiftId: string };
type Fixture = {
  status: string;
  memberIds: string[];
  shifts: { id: string; day: number; capacity: number }[];
  preferences: Pref[];
  bookings: Booking[];
  reverse: boolean;
};

const state = vi.hoisted(() => ({ fixture: null as unknown as Fixture }));

const tx = vi.hoisted(() => ({
  assignment: {
    deleteMany: vi.fn(),
    create: vi.fn(),
  },
}));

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
    templateId: null,
    requiredRoles: [],
    preferences: [],
    assignments: order(state.fixture.bookings.filter((b) => b.shiftId === s.id)),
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

vi.mock("@/lib/db", () => ({
  prisma: {
    environment: {
      findUnique: vi.fn(async () => ({ status: state.fixture.status })),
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
    assignment: { findMany: vi.fn(async () => []) },
    attributeDefinition: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: any) => fn(tx)),
  },
}));

vi.mock("@/lib/repositories/environment.repository", () => ({
  EnvironmentRepository: class {
    findById = vi.fn(async () => ({ id: "env-1", config: { minShiftsPerPerson: 0, balanceThresholds: { minRestHours: 0 } } }));
  },
}));

vi.mock("@/lib/repositories/team-member.repository", () => ({
  TeamMemberRepository: class {
    getAttributes = vi.fn(async () => []);
  },
}));

vi.mock("@/lib/repositories/assignment.repository", () => ({
  AssignmentRepository: class {},
}));

import { runAllocation, type AllocationPreview } from "@/lib/domain/allocation";
import { BadRequestError } from "@/lib/auth/access";
import { ConflictError } from "@/lib/domain/overlap";
import { StatusGuardError } from "@/lib/domain/event-status";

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
    reverse: false,
  };
}

const pairs = (list: { teamMemberId: string; shiftId: string }[]) =>
  list.map((a) => `${a.teamMemberId}:${a.shiftId}`).sort();

beforeEach(() => {
  vi.clearAllMocks();
  state.fixture = baseFixture();
  tx.assignment.deleteMany.mockResolvedValue({ count: 0 });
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

  it("does not book a shift that a member outside the scope already fills", async () => {
    state.fixture.bookings = [{ teamMemberId: "m4", shiftId: "s1" }];

    const result = await preview({ scope: { memberIds: ["m1", "m2"] } });

    expect(result.assignments.filter((a) => a.shiftId === "s1")).toEqual([]);
    expect(result.shiftCoverage.s1).toEqual({ assigned: 1, capacity: 1 });
  });
});

describe("runAllocation commit", () => {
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
