/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Grant } from "@/lib/auth/types";

type Row = Record<string, unknown>;

const store = vi.hoisted(() => ({
  festivals: [] as Row[],
  environments: [] as Row[],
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

// A stand-in for Prisma that honours where (id, festivalId, status, in, not) and select.
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([field, condition]) => {
    if (typeof condition === "object" && condition !== null) {
      if ("in" in condition) return (condition as { in: unknown[] }).in.includes(row[field]);
      if ("not" in condition) return row[field] !== (condition as { not: unknown }).not;
    }
    return row[field] === condition;
  });
}

function project(row: Row, select?: Record<string, unknown>): Row {
  if (!select) return { ...row };
  return Object.fromEntries(
    Object.entries(select)
      .filter(([key, wanted]) => wanted === true && key in row)
      .map(([key]) => [key, row[key]]),
  );
}

function query(rows: Row[], args: { where?: Row; select?: Record<string, unknown> }, first = false) {
  const found = rows.filter((row) => matches(row, args.where ?? {})).map((row) => project(row, args.select));
  return first ? (found[0] ?? null) : found;
}

vi.mock("@/lib/db", () => ({
  prisma: {
    festival: {
      findMany: vi.fn(async (args: { where?: Row; select?: Record<string, unknown> }) =>
        query(store.festivals, args),
      ),
    },
    environment: {
      findMany: vi.fn(async (args: { where?: Row; select?: Record<string, unknown> }) =>
        query(store.environments, args),
      ),
      findFirst: vi.fn(async (args: { where?: Row; select?: Record<string, unknown> }) =>
        query(store.environments, args, true),
      ),
    },
  },
}));

async function startSession(grants: Grant[]) {
  const { writeSession } = await import("@/lib/auth/session");
  await writeSession(grants);
}

beforeEach(() => {
  jar.clear();
  vi.resetModules();
  vi.stubEnv("SESSION_SECRET", "f".repeat(64));
  // The current-trade query takes the first match in array order, so the trade the member may not see comes first.
  store.environments.splice(0, store.environments.length,
    {
      id: "env-other",
      festivalId: "fest-2",
      name: "Gate",
      startDate: new Date("2026-08-01"),
      endDate: new Date("2026-08-02"),
      status: "PLANNING",
      adminPasswordHash: "hash-other-admin",
      adminPwVersion: 0,
      memberPasswordHash: "hash-other-member",
      memberPwVersion: 1,
    },
    {
      id: "env-bar",
      festivalId: "fest-1",
      name: "Bar",
      startDate: new Date("2026-07-01"),
      endDate: new Date("2026-07-02"),
      status: "PLANNING",
      adminPasswordHash: "hash-bar-admin",
      adminPwVersion: 0,
      memberPasswordHash: "hash-bar-member",
      memberPwVersion: 1,
    },
    {
      id: "env-stage",
      festivalId: "fest-1",
      name: "Stage",
      startDate: new Date("2026-07-03"),
      endDate: new Date("2026-07-04"),
      status: "PLANNING",
      adminPasswordHash: null,
      adminPwVersion: 0,
      memberPasswordHash: null,
      memberPwVersion: 0,
    },
  );
  store.festivals.splice(0, store.festivals.length,
    { id: "fest-1", name: "Summer Fest", startDate: new Date("2026-07-01"), endDate: new Date("2026-07-04"), adminPwVersion: 1 },
    { id: "fest-2", name: "Winter Fest", startDate: new Date("2026-08-01"), endDate: new Date("2026-08-02"), adminPwVersion: 0 },
  );
});

describe("GET /api/environments", () => {
  it("member of one trade lists only that trade", async () => {
    await startSession([{ role: "member", scopeId: "env-bar", v: 1 }]);
    const { GET } = await import("@/app/api/environments/route");

    const body = await (await GET(new Request("http://localhost/api/environments"), undefined)).json();

    expect(body.data.map((env: Row) => env.id)).toEqual(["env-bar"]);
  });

  it("festival admin lists all trades of the festival and only that festival", async () => {
    await startSession([{ role: "festivalAdmin", scopeId: "fest-1", v: 1 }]);
    const { GET } = await import("@/app/api/environments/route");

    const body = await (await GET(new Request("http://localhost/api/environments"), undefined)).json();

    expect(body.data.map((env: Row) => env.id).sort()).toEqual(["env-bar", "env-stage"]);
  });

  it("global lists everything", async () => {
    await startSession([{ role: "global", scopeId: null, v: 0 }]);
    const { GET } = await import("@/app/api/environments/route");

    const body = await (await GET(new Request("http://localhost/api/environments"), undefined)).json();

    expect(body.data).toHaveLength(3);
  });

  it("the list never contains a password hash field", async () => {
    await startSession([{ role: "global", scopeId: null, v: 0 }]);
    const { GET } = await import("@/app/api/environments/route");

    const body = await (await GET(new Request("http://localhost/api/environments"), undefined)).json();

    for (const env of body.data) {
      expect(env).not.toHaveProperty("adminPasswordHash");
      expect(env).not.toHaveProperty("memberPasswordHash");
    }
  });
});

describe("GET /api/environments/current", () => {
  it("returns the current trade among the accessible ones", async () => {
    await startSession([{ role: "member", scopeId: "env-bar", v: 1 }]);
    const { GET } = await import("@/app/api/environments/current/route");

    const body = await (await GET(new Request("http://localhost/api/environments/current"), undefined)).json();

    expect(body.data.id).toBe("env-bar");
  });
});

describe("GET /api/festivals", () => {
  it("member of a trade in one festival lists only that festival", async () => {
    await startSession([{ role: "member", scopeId: "env-other", v: 1 }]);
    const { GET } = await import("@/app/api/festivals/route");

    const body = await (await GET(new Request("http://localhost/api/festivals"), undefined)).json();

    expect(body.data.map((festival: Row) => festival.id)).toEqual(["fest-2"]);
  });
});
