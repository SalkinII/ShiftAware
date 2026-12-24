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

  it("destroySession clears the session", async () => {
    const { writeSession } = await import("@/lib/auth/session");
    const { destroySession } = await import("@/lib/auth");
    await writeSession([{ role: "member", scopeId: "env-bar", v: 1 }]);

    await destroySession();

    expect(jar.has("session")).toBe(false);
  });
});
