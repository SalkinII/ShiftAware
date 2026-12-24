import { describe, it, expect, vi, afterEach } from "vitest";

describe("fetchAuthSummary", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the summary from /api/auth/check", async () => {
    const summary = {
      authenticated: true,
      roles: ["global"],
      accessibleEnvironmentIds: "all",
      festivalAdminIds: [],
      isAdmin: true,
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(summary), { status: 200 })));
    const { fetchAuthSummary } = await import("@/lib/auth-client");

    expect(await fetchAuthSummary()).toEqual(summary);
  });

  it("treats a failed request as signed out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("offline");
    }));
    const { fetchAuthSummary } = await import("@/lib/auth-client");

    expect(await fetchAuthSummary()).toMatchObject({ authenticated: false, isAdmin: false });
  });
});
