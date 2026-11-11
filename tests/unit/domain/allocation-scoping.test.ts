/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => {
  const txMock = {
    swapRequest: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    assignment: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockImplementation((args: any) =>
        Promise.resolve({
          id: "a1",
          ...args.data,
          shift: {},
          teamMember: {},
        }),
      ),
    },
  };
  return {
    prisma: {
      $transaction: vi.fn().mockImplementation(async (fn: any) => {
        if (typeof fn === "function") return fn(txMock);
        return Promise.all(fn);
      }),
      environmentRegistration: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
      },
      shift: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
      },
      teamMember: { findMany: vi.fn() },
      environment: { findUnique: vi.fn() },
      assignment: { findMany: vi.fn().mockResolvedValue([]) },
      attributeDefinition: { findMany: vi.fn().mockResolvedValue([]) },
    },
  };
});

vi.mock("@/lib/domain/event-status", () => ({
  assertEventStatusAllows: vi.fn(),
}));

vi.mock("@/lib/algorithm/optimizer", () => ({
  runAssignmentAlgorithm: vi.fn().mockResolvedValue({
    assignments: [],
    violations: [],
    scores: new Map(),
    explanations: new Map(),
  }),
}));

vi.mock("@/lib/repositories/environment.repository", () => ({
  EnvironmentRepository: class {
    findById = vi.fn().mockResolvedValue({ id: "ev1", config: null });
  },
}));

vi.mock("@/lib/repositories/team-member.repository", () => ({
  TeamMemberRepository: class {
    getAttributes = vi.fn().mockResolvedValue([]);
  },
}));

vi.mock("@/lib/repositories/assignment.repository", () => ({
  AssignmentRepository: class {
    createManual = vi.fn();
    delete = vi.fn();
    findById = vi.fn();
    findAll = vi.fn();
    swapAssignments = vi.fn();
  },
}));

import { prisma } from "@/lib/db";
import { runAllocation, createManualAssignment } from "@/lib/domain/allocation";

describe("assignment scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("runAllocation", () => {
    it("loads only event-registered members, not all active members", async () => {
      const mockRegistrations = [
        {
          member: {
            id: "m1",
            isActive: true,
            preferences: [],
            assignments: [],
          },
        },
        {
          member: {
            id: "m2",
            isActive: true,
            preferences: [],
            assignments: [],
          },
        },
      ];

      (prisma.environmentRegistration.findMany as any).mockResolvedValue(
        mockRegistrations,
      );
      (prisma.shift.findMany as any).mockResolvedValue([]);

      await runAllocation("ev1", { dryRun: true });

      expect(prisma.environmentRegistration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { environmentId: "ev1" },
        }),
      );
      expect(prisma.teamMember.findMany).not.toHaveBeenCalled();
    });

    it("passes crossEventAssignments from other-event assignments into runAssignmentAlgorithm", async () => {
      const { runAssignmentAlgorithm } = await import("@/lib/algorithm/optimizer");
      (prisma.environmentRegistration.findMany as any).mockResolvedValue([
        { member: { id: "member-1", preferences: [], assignments: [] } },
      ]);
      (prisma.shift.findMany as any).mockResolvedValue([]);
      (prisma.assignment.findMany as any).mockResolvedValue([
        { teamMemberId: "member-1", shift: { id: "other-shift", environmentId: "evt-2", startTime: new Date(), endTime: new Date() } },
      ]);

      await runAllocation("evt-1", { dryRun: true });

      expect(runAssignmentAlgorithm).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({
          crossEventAssignments: [
            expect.objectContaining({ memberId: "member-1", shift: expect.objectContaining({ id: "other-shift" }) }),
          ],
        }),
      );
    });

    it("passes timeConstraintAttrNames from TIME_CONSTRAINT attribute definitions", async () => {
      const { runAssignmentAlgorithm } = await import("@/lib/algorithm/optimizer");
      (prisma.environmentRegistration.findMany as any).mockResolvedValue([]);
      (prisma.shift.findMany as any).mockResolvedValue([]);
      (prisma.assignment.findMany as any).mockResolvedValue([]);
      (prisma.attributeDefinition.findMany as any).mockResolvedValue([{ name: "availability" }]);

      await runAllocation("evt-1", { dryRun: true });

      expect(runAssignmentAlgorithm).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ timeConstraintAttrNames: ["availability"] }),
      );
    });
  });

  describe("createManualAssignment", () => {
    it("registers an unregistered member in the shift's trade when booking them", async () => {
      const tx = {
        shift: { findUnique: vi.fn().mockResolvedValue({ id: "s1", environmentId: "ev1", capacity: 2 }) },
        environmentRegistration: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: "reg1" }),
        },
      };
      (tx as any).$queryRaw = vi.fn().mockResolvedValue([]);
      (tx as any).environment = { findUnique: vi.fn().mockResolvedValue({ status: "ASSIGNING" }) };
      (tx as any).environmentConfig = { findUnique: vi.fn().mockResolvedValue(null) };
      (tx as any).assignment = { findMany: vi.fn().mockResolvedValue([]) };
      (prisma.$transaction as any).mockImplementationOnce(async (fn: any) => fn(tx));

      const result = await createManualAssignment({ shiftId: "s1", teamMemberId: "m-unregistered" });

      expect(result.registered).toBe(true);
      expect(tx.environmentRegistration.create).toHaveBeenCalledWith({
        data: { memberId: "m-unregistered", environmentId: "ev1", status: "REGISTERED" },
      });
    });
  });
});
