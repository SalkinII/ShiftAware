/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// A member's answers are listed for one trade only; a list without a trade is refused.
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));
const answers = vi.hoisted(() => ({ getAttributes: vi.fn() }));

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
    getAttributes = answers.getAttributes;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  answers.getAttributes.mockResolvedValue([]);
  access.requireAccess.mockImplementation(async () => ({
    grants: [],
    accessibleEnvironmentIds: ["env-bar"],
    accessibleFestivalIds: ["fest-1"],
    roleIn: (scope: unknown) => ((scope as { environmentId?: string }).environmentId === "env-bar" ? "member" : null),
  }));
});

describe("GET /api/members/[id]/attributes", () => {
  const context = { params: Promise.resolve({ id: "m1" }) };

  it("refuses a list that names no trade", async () => {
    const { GET } = await import("@/app/api/members/[id]/attributes/route");

    const res = await GET(new Request("http://localhost/api/members/m1/attributes"), context);

    expect(res.status).toBe(400);
    expect(answers.getAttributes).not.toHaveBeenCalled();
  });

  it("answers 404 for a trade the session cannot reach", async () => {
    const { GET } = await import("@/app/api/members/[id]/attributes/route");

    const res = await GET(new Request("http://localhost/api/members/m1/attributes?environmentId=env-other"), context);

    expect(res.status).toBe(404);
    expect(answers.getAttributes).not.toHaveBeenCalled();
  });

  it("lists the answers to the questions of the trade asked for", async () => {
    const { GET } = await import("@/app/api/members/[id]/attributes/route");

    await GET(new Request("http://localhost/api/members/m1/attributes?environmentId=env-bar"), context);

    expect(answers.getAttributes).toHaveBeenCalledWith("m1", "env-bar");
  });
});
