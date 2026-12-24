/**
 * @vitest-environment node
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => {
  // A commit reads and writes through its transaction client, here the same mock
  const db: any = {
    environmentRegistration: { findMany: vi.fn().mockResolvedValue([]) },
    shift: { findMany: vi.fn().mockResolvedValue([]) },
    environment: { findUnique: vi.fn() },
    environmentConfig: { findUnique: vi.fn().mockResolvedValue(null) },
    teamMemberAttribute: { findMany: vi.fn().mockResolvedValue([]) },
    teamMember: { findMany: vi.fn() },
    assignment: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockImplementation((args: any) => Promise.resolve({ id: "a1", ...args.data })),
    },
    attributeDefinition: { findMany: vi.fn().mockResolvedValue([]) },
  };
  db.$queryRaw = vi.fn().mockResolvedValue([]);
  db.$transaction = vi.fn().mockImplementation(async (fn: any) => fn(db));
  return { prisma: db };
});

vi.mock("@/lib/domain/event-status", () => ({
  assertEventStatusAllows: vi.fn(),
}));

vi.mock("@/lib/algorithm/optimizer", () => ({
  runAssignmentAlgorithm: vi.fn().mockResolvedValue({
    assignments: [
      {
        shiftId: "s1",
        teamMemberId: "m1",
        role: "TEAM_MEMBER",
        isLead: false,
        assignmentType: "ALGORITHM",
      },
    ],
    violations: [],
    scores: new Map([["m1-s1", 0.8]]),
    explanations: new Map([["m1-s1", "good match"]]),
  }),
}));

vi.mock("@/lib/repositories/assignment.repository", () => ({
  AssignmentRepository: class {},
}));

import { prisma } from "@/lib/db";
import { runAllocation, type AllocationPreview } from "@/lib/domain/allocation";

describe("runAllocation transaction safety", () => {
  it("wraps delete + create in a single $transaction", async () => {
    (prisma.environmentRegistration.findMany as any).mockResolvedValue([
      {
        member: {
          id: "m1",
          isActive: true,
          preferences: [],
          assignments: [],
        },
      },
    ]);
    (prisma.shift.findMany as any).mockResolvedValue([
      {
        id: "s1",
        environmentId: "ev1",
        capacity: 2,
        preferences: [],
        assignments: [],
        requiredRoles: [],
        environment: {},
      },
    ]);

    const preview = (await runAllocation("ev1", { dryRun: true })) as AllocationPreview;
    expect(prisma.$transaction).not.toHaveBeenCalled();

    await runAllocation("ev1", { dryRun: false, seed: preview.seed, inputHash: preview.inputHash });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
