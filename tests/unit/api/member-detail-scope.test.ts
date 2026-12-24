/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// A member detail shows only the trades the session reaches: registrations, preferences and assignments
// of other trades stay out of the response.
const access = vi.hoisted(() => ({
  requireAccess: vi.fn(),
}));
const members = vi.hoisted(() => ({
  findByIdWithRelations: vi.fn(),
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/domain/member-scope", () => ({
  requireMemberInReach: vi.fn(async () => undefined),
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/repositories/team-member.repository", () => ({
  TeamMemberRepository: class {
    findByIdWithRelations = members.findByIdWithRelations;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  access.requireAccess.mockImplementation(async () => ({
    grants: [],
    accessibleEnvironmentIds: ["env-bar"],
    accessibleFestivalIds: ["fest-1"],
    roleIn: (scope: unknown) => ((scope as { environmentId?: string }).environmentId === "env-bar" ? "member" : null),
  }));
  members.findByIdWithRelations.mockResolvedValue({
    id: "m1",
    alias: "Wolf",
    environmentRegistrations: [
      { environment: { id: "env-bar", name: "Bar" } },
      { environment: { id: "env-other", name: "Gate" } },
    ],
    preferences: [
      { id: "p1", shift: { environmentId: "env-bar" } },
      { id: "p2", shift: { environmentId: "env-other" } },
    ],
    assignments: [
      { id: "a1", shift: { environmentId: "env-bar" } },
      { id: "a2", shift: { environmentId: "env-other" } },
    ],
  });
});

describe("GET /api/members/[id]", () => {
  it("returns only the registrations, preferences and assignments of the trades the session reaches", async () => {
    const { GET } = await import("@/app/api/members/[id]/route");

    const res = await GET(new Request("http://localhost/api/members/m1"), { params: Promise.resolve({ id: "m1" }) });
    const body = await res.json();

    expect(body.data.environmentRegistrations.map((r: { environment: { id: string } }) => r.environment.id)).toEqual(["env-bar"]);
    expect(body.data.preferences.map((p: { id: string }) => p.id)).toEqual(["p1"]);
    expect(body.data.assignments.map((a: { id: string }) => a.id)).toEqual(["a1"]);
  });
});
