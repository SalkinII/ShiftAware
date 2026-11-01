/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// A swap request list is scoped to a trade the session reaches. A list without a trade is refused.
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));
const swaps = vi.hoisted(() => ({ findAll: vi.fn() }));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/repositories/swap-request.repository", () => ({
  SwapRequestRepository: class {
    findAll = swaps.findAll;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  swaps.findAll.mockResolvedValue([]);
  access.requireAccess.mockImplementation(async () => ({
    grants: [],
    accessibleEnvironmentIds: ["env-bar"],
    accessibleFestivalIds: ["fest-1"],
    roleIn: (scope: unknown) => ((scope as { environmentId?: string }).environmentId === "env-bar" ? "member" : null),
  }));
});

describe("GET /api/swap-requests", () => {
  it("refuses a list that names no trade, even when it names a member", async () => {
    const { GET } = await import("@/app/api/swap-requests/route");

    const res = await GET(new Request("http://localhost/api/swap-requests?memberId=m1"), undefined);

    expect(res.status).toBe(400);
    expect(swaps.findAll).not.toHaveBeenCalled();
  });

  it("limits the list to the trade it asks for", async () => {
    const { GET } = await import("@/app/api/swap-requests/route");

    const res = await GET(new Request("http://localhost/api/swap-requests?environmentId=env-bar&memberId=m1"), undefined);

    expect(res.status).toBe(200);
    expect(swaps.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ requesterId: "m1", toShift: { environmentId: "env-bar" } }),
    );
  });

  it("answers 404 for a trade the session cannot reach", async () => {
    const { GET } = await import("@/app/api/swap-requests/route");

    const res = await GET(new Request("http://localhost/api/swap-requests?environmentId=env-other"), undefined);

    expect(res.status).toBe(404);
    expect(swaps.findAll).not.toHaveBeenCalled();
  });
});
