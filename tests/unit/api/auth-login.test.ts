/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { hashPassword } from "@/lib/auth/passwords";
import { parseSession } from "@/lib/auth/session-token";

const db = vi.hoisted(() => ({
  festivals: [] as Array<Record<string, unknown>>,
  environments: [] as Array<Record<string, unknown>>,
}));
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

function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([field, condition]) => {
    if (field === "OR") {
      return (condition as Record<string, unknown>[]).some((clause) => matches(row, clause));
    }
    if (typeof condition === "object" && condition !== null) {
      if ("in" in condition) return (condition as { in: unknown[] }).in.includes(row[field]);
      if ("not" in condition) return row[field] !== (condition as { not: unknown }).not;
    }
    return row[field] === condition;
  });
}

vi.mock("@/lib/db", () => ({
  prisma: {
    festival: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        db.festivals.filter((row) => matches(row, where)),
      ),
    },
    environment: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        db.environments.filter((row) => matches(row, where)),
      ),
    },
  },
}));

async function login(password: string, ip: string) {
  const { POST } = await import("@/app/api/auth/login/route");
  return POST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ password }),
    }),
  );
}

async function sessionGrants() {
  return (await parseSession(jar.get("session")?.value))?.grants ?? null;
}

beforeEach(() => {
  jar.clear();
  vi.resetModules();
  vi.stubEnv("SESSION_SECRET", "d".repeat(64));
  vi.stubEnv("ADMIN_PASSWORD", "global-admin-pass");
  vi.stubEnv("USER_PASSWORD", "user-pass-1234");
  db.festivals.splice(0, db.festivals.length, {
    id: "fest-1",
    adminPasswordHash: hashPassword("festival-admin-1"),
    adminPwVersion: 1,
  });
  db.environments.splice(0, db.environments.length, {
    id: "env-bar",
    festivalId: "fest-1",
    adminPasswordHash: hashPassword("bar-admin-pass"),
    adminPwVersion: 1,
    memberPasswordHash: hashPassword("bar-member-pass"),
    memberPwVersion: 1,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/auth/login", () => {
  it("a global password starts a global session and lands on /admin/setup", async () => {
    const res = await login("global-admin-pass", "10.0.0.1");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, landing: "/admin/setup" });
    expect(await sessionGrants()).toEqual([{ role: "global", scopeId: null, v: 0 }]);
  });

  it("a festival password lands on /admin/setup", async () => {
    const res = await login("festival-admin-1", "10.0.0.2");

    expect(await res.json()).toMatchObject({ landing: "/admin/setup" });
    expect(await sessionGrants()).toEqual([{ role: "festivalAdmin", scopeId: "fest-1", v: 1 }]);
  });

  it("a trade member password starts a member session and lands on /app/identity", async () => {
    const res = await login("bar-member-pass", "10.0.0.3");

    expect(await res.json()).toMatchObject({ landing: "/app/identity" });
    expect(await sessionGrants()).toEqual([{ role: "member", scopeId: "env-bar", v: 1 }]);
  });

  it("a trade admin password lands on /admin/shifts/schedule", async () => {
    const res = await login("bar-admin-pass", "10.0.0.4");

    expect(await res.json()).toMatchObject({ landing: "/admin/shifts/schedule" });
    expect(await sessionGrants()).toEqual([{ role: "envAdmin", scopeId: "env-bar", v: 1 }]);
  });

  it("an unknown password is 401 Invalid password and sets no session", async () => {
    const res = await login("not-a-password", "10.0.0.5");

    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: "Invalid password" });
    expect(jar.has("session")).toBe(false);
  });

  it("USER_PASSWORD has no effect", async () => {
    const res = await login("user-pass-1234", "10.0.0.6");

    expect(res.status).toBe(401);
  });
});
