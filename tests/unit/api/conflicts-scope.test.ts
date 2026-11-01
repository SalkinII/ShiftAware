/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// The conflicts of one trade are read for that trade in the database: other trades' assignments, shifts and
// members never reach the listing, not even as swap candidates.
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));
const repos = vi.hoisted(() => ({
  findAllWithShiftAndMember: vi.fn(),
  findAllWithAssignments: vi.fn(),
  findActiveWithAssignments: vi.fn(),
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/repositories/assignment.repository", () => ({
  AssignmentRepository: class {
    findAllWithShiftAndMember = repos.findAllWithShiftAndMember;
  },
}));
vi.mock("@/lib/repositories/shift.repository", () => ({
  ShiftRepository: class {
    findAllWithAssignments = repos.findAllWithAssignments;
  },
}));
vi.mock("@/lib/repositories/team-member.repository", () => ({
  TeamMemberRepository: class {
    findActiveWithAssignments = repos.findActiveWithAssignments;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  access.requireAccess.mockImplementation(async () => ({
    grants: [],
    accessibleEnvironmentIds: ["env-bar"],
    accessibleFestivalIds: ["fest-1"],
    roleIn: () => "envAdmin",
  }));
  repos.findAllWithShiftAndMember.mockResolvedValue([]);
  repos.findAllWithAssignments.mockResolvedValue([]);
  repos.findActiveWithAssignments.mockResolvedValue([]);
});

describe("GET /api/conflicts", () => {
  it("reads the assignments, shifts and members of the trade asked for", async () => {
    const { GET } = await import("@/app/api/conflicts/route");

    const res = await GET(new Request("http://localhost/api/conflicts?environmentId=env-bar"), undefined);

    expect(res.status).toBe(200);
    expect(repos.findAllWithShiftAndMember).toHaveBeenCalledWith("env-bar");
    expect(repos.findAllWithAssignments).toHaveBeenCalledWith("env-bar");
    expect(repos.findActiveWithAssignments).toHaveBeenCalledWith("env-bar");
  });
});
