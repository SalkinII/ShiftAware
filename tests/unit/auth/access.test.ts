/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const store = vi.hoisted(() => ({
  festivals: [] as Array<{ id: string; adminPwVersion: number }>,
  environments: [] as Array<{
    id: string;
    festivalId: string;
    adminPwVersion: number;
    memberPwVersion: number;
  }>,
}));

const session = vi.hoisted(() => ({
  readSession: vi.fn(),
  writeSession: vi.fn(),
  clearSession: vi.fn(),
}));

function matches(row: Record<string, unknown>, where: Record<string, unknown>) {
  return Object.entries(where).every(([field, condition]) => {
    if (typeof condition === "object" && condition !== null && "in" in condition) {
      return (condition as { in: unknown[] }).in.includes(row[field]);
    }
    return row[field] === condition;
  });
}

vi.mock("@/lib/db", () => ({
  prisma: {
    festival: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        store.festivals.filter((row) => matches(row, where)),
      ),
    },
    environment: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        store.environments.filter((row) => matches(row, where)),
      ),
    },
  },
}));
vi.mock("@/lib/auth/session", () => session);

import {
  ForbiddenError,
  getAccessContext,
  NotFoundError,
  requireAccess,
  UnauthorizedError,
} from "@/lib/auth/access";

const sessionWith = (grants: unknown[]) =>
  session.readSession.mockResolvedValue({ grants, exp: Date.now() + 60_000 });

beforeEach(() => {
  vi.clearAllMocks();
  store.festivals.splice(0, store.festivals.length,
    { id: "fest-1", adminPwVersion: 1 },
    { id: "fest-2", adminPwVersion: 0 },
  );
  store.environments.splice(0, store.environments.length,
    { id: "env-bar", festivalId: "fest-1", adminPwVersion: 0, memberPwVersion: 1 },
    { id: "env-stage", festivalId: "fest-1", adminPwVersion: 0, memberPwVersion: 1 },
    { id: "env-other", festivalId: "fest-2", adminPwVersion: 0, memberPwVersion: 1 },
  );
});

describe("requireAccess", () => {
  it("no session throws Unauthorized", async () => {
    session.readSession.mockResolvedValue(null);

    await expect(requireAccess({ environmentId: "env-bar" }, "member")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("member of trade A on trade A with minRole member passes", async () => {
    sessionWith([{ role: "member", scopeId: "env-bar", v: 1 }]);

    await expect(requireAccess({ environmentId: "env-bar" }, "member")).resolves.toBeDefined();
  });

  it("member of trade A on trade A with minRole envAdmin is Forbidden", async () => {
    sessionWith([{ role: "member", scopeId: "env-bar", v: 1 }]);

    await expect(requireAccess({ environmentId: "env-bar" }, "envAdmin")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("member of trade A on trade B (same festival) is NotFound", async () => {
    sessionWith([{ role: "member", scopeId: "env-bar", v: 1 }]);

    await expect(requireAccess({ environmentId: "env-stage" }, "member")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("festivalAdmin of F covers every trade of F, NotFound on another festival's trade", async () => {
    sessionWith([{ role: "festivalAdmin", scopeId: "fest-1", v: 1 }]);

    await expect(requireAccess({ environmentId: "env-stage" }, "envAdmin")).resolves.toBeDefined();
    await expect(requireAccess({ environmentId: "env-other" }, "member")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("global covers everything", async () => {
    sessionWith([{ role: "global", scopeId: null, v: 0 }]);

    await expect(requireAccess({ environmentId: "env-other" }, "envAdmin")).resolves.toBeDefined();
    await expect(requireAccess("global", "global")).resolves.toBeDefined();
  });

  it("the global scope is Forbidden without a global grant", async () => {
    sessionWith([{ role: "envAdmin", scopeId: "env-bar", v: 0 }]);

    await expect(requireAccess("global", "any")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a festival scope is Forbidden to a trade admin of that festival", async () => {
    sessionWith([{ role: "envAdmin", scopeId: "env-bar", v: 0 }]);

    await expect(requireAccess({ festivalId: "fest-1" }, "festivalAdmin")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("a session scope passes for any grant with minRole any", async () => {
    sessionWith([{ role: "member", scopeId: "env-bar", v: 1 }]);

    await expect(requireAccess("session", "any")).resolves.toBeDefined();
  });
});

describe("getAccessContext", () => {
  it("a grant whose v differs from the scope's current pwVersion is dropped and the cookie rewritten", async () => {
    sessionWith([
      { role: "member", scopeId: "env-bar", v: 0 },
      { role: "member", scopeId: "env-stage", v: 1 },
    ]);

    const access = await getAccessContext();

    expect(access.grants).toEqual([{ role: "member", scopeId: "env-stage", v: 1 }]);
    expect(session.writeSession).toHaveBeenCalledWith([{ role: "member", scopeId: "env-stage", v: 1 }]);
  });

  it("all grants stale throws Unauthorized", async () => {
    sessionWith([{ role: "member", scopeId: "env-bar", v: 0 }]);

    await expect(getAccessContext()).rejects.toBeInstanceOf(UnauthorizedError);
    expect(session.clearSession).toHaveBeenCalled();
  });

  it("lists the trades of a festival grant and the trades of trade grants", async () => {
    sessionWith([
      { role: "festivalAdmin", scopeId: "fest-1", v: 1 },
      { role: "member", scopeId: "env-other", v: 1 },
    ]);

    const access = await getAccessContext();

    expect(access.accessibleEnvironmentIds).toEqual(
      expect.arrayContaining(["env-bar", "env-stage", "env-other"]),
    );
    expect(access.accessibleEnvironmentIds).toHaveLength(3);
    expect(access.accessibleFestivalIds).toEqual(expect.arrayContaining(["fest-1", "fest-2"]));
  });

  it("a global grant lists every trade and festival", async () => {
    sessionWith([{ role: "global", scopeId: null, v: 0 }]);

    const access = await getAccessContext();

    expect(access.accessibleEnvironmentIds).toBe("all");
    expect(access.accessibleFestivalIds).toBe("all");
  });
});
