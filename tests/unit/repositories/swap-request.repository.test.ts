import { describe, it, expect, vi, beforeEach } from "vitest";
import { SwapRequestRepository } from "@/lib/repositories/swap-request.repository";
import { SwapStatus } from "@prisma/client";

// Mock the prisma client
vi.mock("@/lib/db", () => ({
  prisma: {
    swapRequest: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      delete: vi.fn(),
    },
    assignment: {
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

// Import after mock
const { prisma } = await import("@/lib/db");

describe("SwapRequestRepository", () => {
  let repo: SwapRequestRepository;

  beforeEach(() => {
    repo = new SwapRequestRepository();
    vi.clearAllMocks();
  });

  it("should find all swap requests with includes", async () => {
    const mockRequests = [
      {
        id: "req-1",
        requesterId: "member-1",
        fromAssignmentId: "assign-1",
        toShiftId: "shift-2",
        matchedWithId: null,
        status: SwapStatus.PENDING,
        requester: { id: "member-1", alias: "john" },
        fromAssignment: {
          id: "assign-1",
          role: "TEAM_MEMBER",
          shift: { id: "shift-1", template: { id: "tmpl-1", name: "Mobile" } },
        },
        toShift: {
          id: "shift-2",
          capacity: 4,
          assignments: [],
          template: { id: "tmpl-2", name: "Supervision" },
        },
        matchedWith: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    vi.mocked(prisma.swapRequest.findMany).mockResolvedValue(mockRequests as any);

    const result = await repo.findAll();

    expect(result).toEqual(mockRequests);
    expect(prisma.swapRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          fromAssignment: expect.objectContaining({
            include: expect.objectContaining({
              shift: expect.objectContaining({
                include: expect.objectContaining({ template: true }),
              }),
            }),
          }),
          toShift: expect.objectContaining({
            include: expect.objectContaining({
              assignments: true,
              template: true,
            }),
          }),
        }),
      }),
    );
  });

  it("should find swap request by ID", async () => {
    const mockRequest = {
      id: "req-1",
      requesterId: "member-1",
      fromAssignmentId: "assign-1",
      toShiftId: "shift-2",
      matchedWithId: null,
      status: SwapStatus.PENDING,
      requester: { id: "member-1", alias: "john" },
      fromAssignment: {
        id: "assign-1",
        shift: { id: "shift-1" },
        teamMember: { id: "member-1" },
      },
      toShift: { id: "shift-2" },
      matchedWith: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.mocked(prisma.swapRequest.findUnique).mockResolvedValue(mockRequest);

    const result = await repo.findById("req-1");

    expect(result).toEqual(mockRequest);
  });

  it("findById includes matchedBy relation", async () => {
    const mockRequest = {
      id: "req-1",
      status: "MATCHED",
      requesterId: "member-1",
      fromAssignmentId: "assign-1",
      toShiftId: "shift-2",
      matchedWithId: null,
      matchedWith: null,
      matchedBy: {
        id: "req-canonical",
        fromAssignmentId: "assign-2",
      },
      requester: { id: "member-1", alias: "Bear" },
      fromAssignment: { id: "assign-1", shiftId: "shift-1", shift: {} },
      toShift: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    vi.mocked(prisma.swapRequest.findUnique).mockResolvedValue(mockRequest as any);

    const result = await repo.findById("req-1");

    expect(prisma.swapRequest.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          matchedBy: expect.objectContaining({
            include: expect.objectContaining({ fromAssignment: true }),
          }),
        }),
      }),
    );
    expect(result.matchedBy?.id).toBe("req-canonical");
  });

  it("should create swap request", async () => {
    const input = {
      requester: { connect: { id: "member-1" } },
      fromAssignment: { connect: { id: "assign-1" } },
      toShift: { connect: { id: "shift-2" } },
    };

    const mockRequest = {
      id: "req-2",
      requesterId: "member-1",
      fromAssignmentId: "assign-1",
      toShiftId: "shift-2",
      matchedWithId: null,
      status: SwapStatus.PENDING,
      requester: { id: "member-1", alias: "john" },
      fromAssignment: { id: "assign-1", shift: { id: "shift-1" } },
      toShift: { id: "shift-2" },
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.mocked(prisma.swapRequest.create).mockResolvedValue(mockRequest);

    const result = await repo.create(input);

    expect(result).toEqual(mockRequest);
  });

  it("should find matching request", async () => {
    const mockMatch = {
      id: "req-match",
      status: SwapStatus.PENDING,
      toShiftId: "shift-1",
      fromAssignmentId: "assign-2",
      matchedWithId: null,
      requesterId: "member-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.mocked(prisma.swapRequest.findFirst).mockResolvedValue(mockMatch);

    const result = await repo.findMatchingRequest(
      "req-1",
      "shift-1",
      "shift-2",
    );

    expect(result).toEqual(mockMatch);
    expect(prisma.swapRequest.findFirst).toHaveBeenCalledWith({
      where: {
        status: "PENDING",
        toShiftId: "shift-1",
        fromAssignment: { shiftId: "shift-2" },
        id: { not: "req-1" },
      },
    });
  });

  it("should execute auto-match transaction", async () => {
    const mockResults = [
      { id: "req-1", status: "MATCHED", matchedWithId: "req-2" },
      { id: "req-2", status: "MATCHED" },
    ];

    vi.mocked(prisma.$transaction).mockResolvedValue(mockResults);

    const result = await repo.executeAutoMatch("req-1", "req-2");

    expect(result).toEqual(mockResults);
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it("executeApprovedSwap nulls matchedWithId and deletes both swap requests", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (prisma.$transaction as any).mockImplementation(async (ops: any[]) => {
      return Promise.all(ops.map((op) => Promise.resolve(op)));
    });
    vi.mocked(prisma.assignment.update).mockResolvedValue({} as any);
    vi.mocked(prisma.swapRequest.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.swapRequest.deleteMany).mockResolvedValue({ count: 2 });

    await repo.executeApprovedSwap(
      "req-1",
      "req-2",
      "assign-1",
      "assign-2",
      "shift-2",
      "shift-1",
    );

    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it("cancelRequest hard-deletes a pending request", async () => {
    vi.mocked(prisma.swapRequest.findUnique).mockResolvedValue({
      id: "req-1",
      status: "PENDING",
    } as any);
    vi.mocked(prisma.swapRequest.delete).mockResolvedValue({ id: "req-1" } as any);

    await repo.cancelRequest("req-1");

    expect(prisma.swapRequest.delete).toHaveBeenCalledWith({ where: { id: "req-1" } });
    expect(prisma.swapRequest.update).not.toHaveBeenCalled();
  });

  it("declineMatchedPair (canonical) nulls own FK, reverts partner to PENDING, deletes canonical", async () => {
    (prisma.$transaction as any).mockImplementation(async (ops: any[]) =>
      Promise.all(ops.map((op) => Promise.resolve(op))),
    );
    vi.mocked(prisma.swapRequest.update).mockResolvedValue({} as any);
    vi.mocked(prisma.swapRequest.delete).mockResolvedValue({ id: "req-1" } as any);

    await repo.declineMatchedPair("req-1", "req-2", true);

    expect(prisma.$transaction).toHaveBeenCalled();
    const ops = (prisma.$transaction as any).mock.calls[0][0];
    expect(ops).toHaveLength(3); // null FK, revert partner, delete
  });

  it("declineMatchedPair (partner) nulls canonical FK and reverts to PENDING, deletes partner", async () => {
    (prisma.$transaction as any).mockImplementation(async (ops: any[]) =>
      Promise.all(ops.map((op) => Promise.resolve(op))),
    );
    vi.mocked(prisma.swapRequest.update).mockResolvedValue({} as any);
    vi.mocked(prisma.swapRequest.delete).mockResolvedValue({ id: "req-p" } as any);

    await repo.declineMatchedPair("req-p", "req-canonical", false);

    expect(prisma.$transaction).toHaveBeenCalled();
    const ops = (prisma.$transaction as any).mock.calls[0][0];
    expect(ops).toHaveLength(2); // revert+null canonical, delete partner
  });

  it("should throw error when cancelling non-pending request", async () => {
    vi.mocked(prisma.swapRequest.findUnique).mockResolvedValue({
      id: "req-1",
      status: "MATCHED",
    } as any);

    await expect(repo.cancelRequest("req-1")).rejects.toThrow(
      "only cancel pending",
    );
  });
});
