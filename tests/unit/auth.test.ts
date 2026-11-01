import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const jar = vi.hoisted(() => new Map<string, { value: string }>());

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => {
      jar.set(name, { value });
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  })),
}));

describe("auth - session wrappers", () => {
  beforeEach(() => {
    jar.clear();
    vi.stubEnv("SESSION_SECRET", "b".repeat(64));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("isAuthenticated is true for a valid session", async () => {
    const { writeSession } = await import("@/lib/auth/session");
    const { isAuthenticated } = await import("@/lib/auth");
    await writeSession([{ role: "member", scopeId: "env-bar", v: 1 }]);

    expect(await isAuthenticated()).toBe(true);
  });

  it("isAuthenticated is false for an unsigned session value", async () => {
    jar.set("session", { value: '{"grants":[],"exp":9999999999999}' });
    const { isAuthenticated } = await import("@/lib/auth");

    expect(await isAuthenticated()).toBe(false);
  });

  it("isAdmin is true only for a global grant", async () => {
    const { writeSession } = await import("@/lib/auth/session");
    const { isAdmin } = await import("@/lib/auth");

    await writeSession([{ role: "envAdmin", scopeId: "env-bar", v: 1 }]);
    expect(await isAdmin()).toBe(false);

    await writeSession([{ role: "global", scopeId: null, v: 0 }]);
    expect(await isAdmin()).toBe(true);
  });

  it("destroySession clears the session", async () => {
    const { writeSession } = await import("@/lib/auth/session");
    const { destroySession } = await import("@/lib/auth");
    await writeSession([{ role: "member", scopeId: "env-bar", v: 1 }]);

    await destroySession();

    expect(jar.has("session")).toBe(false);
  });
});
