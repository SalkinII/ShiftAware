/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { hashPassword } from "@/lib/auth/passwords";
import { parseSession } from "@/lib/auth/session-token";
import type { Grant } from "@/lib/auth/types";

const db = vi.hoisted(() => ({
  festivals: [] as Array<Record<string, unknown>>,
  environments: [] as Array<Record<string, unknown>>,
}));
const jar = vi.hoisted(() => new Map<string, { value: string }>());
const registration = vi.hoisted(() => ({
  findRegistration: vi.fn(),
  createRegistration: vi.fn(),
  countRegistrationsForMember: vi.fn(),
}));
const members = vi.hoisted(() => ({ findExistingById: vi.fn() }));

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

vi.mock("@/lib/repositories/environment-registration.repository", () => ({
  EnvironmentRegistrationRepository: class {
    findRegistration = registration.findRegistration;
    createRegistration = registration.createRegistration;
    countRegistrationsForMember = registration.countRegistrationsForMember;
  },
}));
vi.mock("@/lib/repositories/team-member.repository", () => ({
  TeamMemberRepository: class {
    findExistingById = members.findExistingById;
  },
}));

async function startSession(grants: Grant[]) {
  const { writeSession } = await import("@/lib/auth/session");
  await writeSession(grants);
}

async function postGrant(body: unknown) {
  const { POST } = await import("@/app/api/auth/grants/route");
  return POST(
    new Request("http://localhost/api/auth/grants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function sessionGrants() {
  return (await parseSession(jar.get("session")?.value))?.grants ?? null;
}

beforeEach(() => {
  jar.clear();
  vi.resetModules();
  vi.clearAllMocks();
  registration.findRegistration.mockReset();
  registration.createRegistration.mockReset();
  registration.countRegistrationsForMember.mockReset();
  members.findExistingById.mockReset();
  members.findExistingById.mockResolvedValue({ id: "member-1" });
  registration.countRegistrationsForMember.mockResolvedValue(0);
  vi.stubEnv("SESSION_SECRET", "d".repeat(64));
  vi.stubEnv("ADMIN_PASSWORD", "global-admin-pass");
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

describe("POST /api/auth/grants", () => {
  it("adds the grant of a second password to the existing session", async () => {
    await startSession([{ role: "member", scopeId: "env-bar", v: 1 }]);

    const res = await postGrant({ password: "festival-admin-1" });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true });
    expect(await sessionGrants()).toEqual([
      { role: "member", scopeId: "env-bar", v: 1 },
      { role: "festivalAdmin", scopeId: "fest-1", v: 1 },
    ]);
  });

  it("rejects a request without a session with 401", async () => {
    const res = await postGrant({ password: "festival-admin-1" });

    expect(res.status).toBe(401);
  });

  it("rejects an unknown password with 401 and keeps the session as it was", async () => {
    await startSession([{ role: "member", scopeId: "env-bar", v: 1 }]);

    const res = await postGrant({ password: "not-a-password" });

    expect(res.status).toBe(401);
    expect(await sessionGrants()).toEqual([{ role: "member", scopeId: "env-bar", v: 1 }]);
  });

  it("a member grant with memberId registers the profile once", async () => {
    registration.findRegistration.mockResolvedValueOnce(null).mockResolvedValue({ id: "reg-1" });
    await startSession([{ role: "festivalAdmin", scopeId: "fest-1", v: 1 }]);

    await postGrant({ password: "bar-member-pass", memberId: "member-1" });
    await postGrant({ password: "bar-member-pass", memberId: "member-1" });

    expect(registration.createRegistration).toHaveBeenCalledTimes(1);
    expect(registration.createRegistration).toHaveBeenCalledWith("env-bar", "member-1", "REGISTERED");
  });

  it("a member grant joins only a profile with no trade yet", async () => {
    registration.findRegistration.mockResolvedValue(null);
    registration.countRegistrationsForMember.mockResolvedValue(1);
    await startSession([{ role: "festivalAdmin", scopeId: "fest-1", v: 1 }]);

    const res = await postGrant({ password: "bar-member-pass", memberId: "member-1" });

    expect(res.status).toBe(403);
    expect(registration.createRegistration).not.toHaveBeenCalled();
    expect(await sessionGrants()).toEqual([{ role: "festivalAdmin", scopeId: "fest-1", v: 1 }]);
  });

  it("a member grant with an unknown memberId is 404", async () => {
    members.findExistingById.mockResolvedValue(null);
    await startSession([{ role: "festivalAdmin", scopeId: "fest-1", v: 1 }]);

    const res = await postGrant({ password: "bar-member-pass", memberId: "missing" });

    expect(res.status).toBe(404);
    expect(registration.createRegistration).not.toHaveBeenCalled();
    expect(await sessionGrants()).toEqual([{ role: "festivalAdmin", scopeId: "fest-1", v: 1 }]);
  });
});
