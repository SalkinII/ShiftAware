/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const jar = vi.hoisted(
  () => new Map<string, { value: string; options?: Record<string, unknown> }>(),
);

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      jar.set(name, { value, options });
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  })),
}));

import { signValue } from "@/lib/crypto";
import { addGrant, clearSession, readSession, writeSession } from "@/lib/auth/session";
import type { Grant } from "@/lib/auth/session";

const grants: Grant[] = [
  { role: "member", scopeId: "env-bar", v: 1 },
  { role: "global", scopeId: null, v: 0 },
];

beforeEach(() => {
  jar.clear();
  vi.stubEnv("SESSION_SECRET", "b".repeat(64));
  vi.stubEnv("SESSION_TIMEOUT_MINUTES", "60");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("session grants", () => {
  it("writeSession then readSession round-trips grants", async () => {
    await writeSession(grants);

    const session = await readSession();

    expect(session?.grants).toEqual(grants);
  });

  it("a tampered cookie reads as null", async () => {
    await writeSession(grants);
    const cookie = jar.get("session")!;
    jar.set("session", { ...cookie, value: cookie.value.replace("env-bar", "env-zzz") });

    expect(await readSession()).toBeNull();
  });

  it("an expired cookie reads as null", async () => {
    const expired = await signValue(JSON.stringify({ grants, exp: Date.now() - 1 }));
    jar.set("session", { value: expired });

    expect(await readSession()).toBeNull();
  });

  it("addGrant replaces the same role and scope", () => {
    const replaced = addGrant([{ role: "member", scopeId: "env-bar", v: 1 }], {
      role: "member",
      scopeId: "env-bar",
      v: 2,
    });

    expect(replaced).toEqual([{ role: "member", scopeId: "env-bar", v: 2 }]);
  });

  it("addGrant keeps other grants", () => {
    const added = addGrant([{ role: "member", scopeId: "env-bar", v: 1 }], {
      role: "envAdmin",
      scopeId: "env-bar",
      v: 0,
    });

    expect(added).toEqual([
      { role: "member", scopeId: "env-bar", v: 1 },
      { role: "envAdmin", scopeId: "env-bar", v: 0 },
    ]);
  });

  it("the cookie is httpOnly", async () => {
    await writeSession(grants);

    expect(jar.get("session")?.options).toMatchObject({ httpOnly: true, path: "/" });
  });

  it("clearSession deletes it", async () => {
    await writeSession(grants);

    await clearSession();

    expect(jar.has("session")).toBe(false);
  });
});
