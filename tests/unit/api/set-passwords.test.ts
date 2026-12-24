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
const audit = vi.hoisted(() => ({ createAuditLog: vi.fn() }));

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

vi.mock("@/lib/utils/audit", () => ({ createAuditLog: audit.createAuditLog }));

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([field, condition]) => {
    if (field === "OR") {
      return (condition as Row[]).some((clause) => matches(row, clause));
    }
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

// Applies a Prisma update to the stored row, including the { increment } form used for password versions.
function apply(row: Row, data: Row) {
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "object" && value !== null && "increment" in value) {
      row[key] = (row[key] as number) + (value as { increment: number }).increment;
    } else {
      row[key] = value;
    }
  }
}

function findRow(rows: Row[], where: Row) {
  return rows.find((row) => matches(row, where));
}

vi.mock("@/lib/db", () => ({
  prisma: {
    festival: {
      findMany: vi.fn(async (args: { where?: Row; select?: Record<string, unknown> }) =>
        query(store.festivals, args),
      ),
      findUnique: vi.fn(async (args: { where: Row; select?: Record<string, unknown> }) =>
        query(store.festivals, args, true),
      ),
      update: vi.fn(async (args: { where: Row; data: Row; select?: Record<string, unknown> }) => {
        const row = findRow(store.festivals, args.where)!;
        apply(row, args.data);
        return project(row, args.select);
      }),
    },
    environment: {
      findMany: vi.fn(async (args: { where?: Row; select?: Record<string, unknown> }) =>
        query(store.environments, args),
      ),
      findFirst: vi.fn(async (args: { where?: Row; select?: Record<string, unknown> }) =>
        query(store.environments, args, true),
      ),
      findUnique: vi.fn(async (args: { where: Row; select?: Record<string, unknown> }) =>
        query(store.environments, args, true),
      ),
      update: vi.fn(async (args: { where: Row; data: Row; select?: Record<string, unknown> }) => {
        const row = findRow(store.environments, args.where)!;
        apply(row, args.data);
        return { ...row };
      }),
    },
  },
}));

async function startSession(grants: Grant[]) {
  const { writeSession } = await import("@/lib/auth/session");
  await writeSession(grants);
}

function putFestival(id: string, body: unknown) {
  return import("@/app/api/festivals/[id]/route").then(({ PUT }) =>
    PUT(
      new Request(`http://localhost/api/festivals/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
    ),
  );
}

function putEnvironment(id: string, body: unknown) {
  return import("@/app/api/environments/[id]/route").then(({ PUT }) =>
    PUT(
      new Request(`http://localhost/api/environments/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
    ),
  );
}

beforeEach(() => {
  jar.clear();
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("SESSION_SECRET", "a".repeat(64));
  vi.stubEnv("ADMIN_PASSWORD", "global-admin-pass");
  store.festivals.splice(0, store.festivals.length,
    { id: "fest-1", name: "Summer Fest", startDate: new Date("2026-07-01"), endDate: new Date("2026-07-04"), adminPasswordHash: null, adminPwVersion: 0 },
  );
  store.environments.splice(0, store.environments.length,
    {
      id: "env-bar",
      festivalId: "fest-1",
      name: "Bar",
      startDate: new Date("2026-07-01"),
      endDate: new Date("2026-07-02"),
      status: "PLANNING",
      adminPasswordHash: null,
      adminPwVersion: 0,
      memberPasswordHash: null,
      memberPwVersion: 0,
    },
  );
});

describe("PUT /api/festivals/[id] - festival admin password", () => {
  it("global sets a festival admin password and pwVersion increments", async () => {
    await startSession([{ role: "global", scopeId: null, v: 0 }]);

    const res = await putFestival("fest-1", { adminPassword: "festival-admin-pass" });
    const body = await res.json();

    expect(res.status).toBe(200);
    const row = store.festivals.find((festival) => festival.id === "fest-1")!;
    expect(row.adminPwVersion).toBe(1);
    expect(row.adminPasswordHash).not.toBeNull();
    expect(body.data.adminPasswordSet).toBe(true);
    expect(body.data).not.toHaveProperty("adminPasswordHash");
    expect(body.data).not.toHaveProperty("adminPwVersion");
  });

  it("a festival admin sets their own festival password", async () => {
    await startSession([{ role: "festivalAdmin", scopeId: "fest-1", v: 0 }]);

    const res = await putFestival("fest-1", { adminPassword: "festival-admin-pass" });

    expect(res.status).toBe(200);
    expect(store.festivals[0].adminPasswordHash).not.toBeNull();
    expect(store.festivals[0].adminPwVersion).toBe(1);
  });

  it("a trade admin cannot set the festival password of its festival (403)", async () => {
    await startSession([{ role: "envAdmin", scopeId: "env-bar", v: 0 }]);

    const res = await putFestival("fest-1", { adminPassword: "festival-admin-pass" });

    expect(res.status).toBe(403);
    expect(store.festivals[0].adminPasswordHash).toBeNull();
    expect(store.festivals[0].adminPwVersion).toBe(0);
  });

  it("the plaintext password never reaches the audit log", async () => {
    await startSession([{ role: "global", scopeId: null, v: 0 }]);

    await putFestival("fest-1", { adminPassword: "festival-admin-pass" });

    expect(JSON.stringify(audit.createAuditLog.mock.calls)).not.toContain("festival-admin-pass");
  });
});

describe("PUT /api/environments/[id] - trade passwords", () => {
  it("festival admin sets a trade admin and member password", async () => {
    await startSession([{ role: "festivalAdmin", scopeId: "fest-1", v: 0 }]);

    const res = await putEnvironment("env-bar", {
      adminPassword: "bar-admin-pass-1",
      memberPassword: "bar-member-pass-1",
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    const row = store.environments.find((environment) => environment.id === "env-bar")!;
    expect(row.adminPwVersion).toBe(1);
    expect(row.memberPwVersion).toBe(1);
    expect(body.data).toMatchObject({ adminPasswordSet: true, memberPasswordSet: true });
    expect(body.data).not.toHaveProperty("adminPasswordHash");
    expect(body.data).not.toHaveProperty("memberPasswordHash");
    expect(body.data).not.toHaveProperty("adminPwVersion");
    expect(body.data).not.toHaveProperty("memberPwVersion");
  });

  it("a trade admin sets the trade admin and member passwords of their trade", async () => {
    await startSession([{ role: "envAdmin", scopeId: "env-bar", v: 0 }]);

    const res = await putEnvironment("env-bar", {
      adminPassword: "bar-admin-pass-1",
      memberPassword: "bar-member-pass-1",
    });

    expect(res.status).toBe(200);
    expect(store.environments[0].adminPwVersion).toBe(1);
    expect(store.environments[0].memberPwVersion).toBe(1);
  });

  it("a trade admin cannot set passwords of another trade (404)", async () => {
    store.environments.push({ ...store.environments[0], id: "env-tap", name: "Tap" });
    await startSession([{ role: "envAdmin", scopeId: "env-bar", v: 0 }]);

    const res = await putEnvironment("env-tap", { memberPassword: "tap-member-pass-1" });

    expect(res.status).toBe(404);
    expect(store.environments[1].memberPwVersion).toBe(0);
  });

  it("a festival admin sets a new trade admin password after it was cleared", async () => {
    await startSession([{ role: "festivalAdmin", scopeId: "fest-1", v: 0 }]);

    store.environments[0].adminPasswordHash = "existing-hash";

    const cleared = await putEnvironment("env-bar", { adminPassword: null });

    expect(cleared.status).toBe(200);
    expect(store.environments[0].adminPasswordHash).toBeNull();
    expect(store.environments[0].adminPwVersion).toBe(1);

    const reset = await putEnvironment("env-bar", { adminPassword: "bar-admin-pass-2" });

    expect(reset.status).toBe(200);
    expect(store.environments[0].adminPasswordHash).not.toBeNull();
    expect(store.environments[0].adminPwVersion).toBe(2);
  });

  it("a member cannot set a password of their own trade (403)", async () => {
    await startSession([{ role: "member", scopeId: "env-bar", v: 0 }]);

    const res = await putEnvironment("env-bar", { memberPassword: "bar-member-pass-1" });

    expect(res.status).toBe(403);
    expect(store.environments[0].memberPasswordHash).toBeNull();
    expect(store.environments[0].memberPwVersion).toBe(0);
  });

  it("a festival admin of another festival cannot set a trade password (404)", async () => {
    store.festivals.push({ ...store.festivals[0], id: "fest-2", name: "Winter Fest" });
    await startSession([{ role: "festivalAdmin", scopeId: "fest-2", v: 0 }]);

    const res = await putEnvironment("env-bar", { adminPassword: "bar-admin-pass-1" });

    expect(res.status).toBe(404);
    expect(store.environments[0].adminPasswordHash).toBeNull();
    expect(store.environments[0].adminPwVersion).toBe(0);
  });

  it("an admin who changes their own password stays signed in", async () => {
    await startSession([{ role: "envAdmin", scopeId: "env-bar", v: 0 }]);

    const put = await putEnvironment("env-bar", { adminPassword: "bar-admin-pass-1" });
    const { GET } = await import("@/app/api/environments/[id]/route");
    const get = await GET(new Request("http://localhost/api/environments/env-bar"), {
      params: Promise.resolve({ id: "env-bar" }),
    });

    expect(put.status).toBe(200);
    expect(get.status).toBe(200);
  });

  it("changing the own password keeps the other grants", async () => {
    store.environments.push({ ...store.environments[0], id: "env-tap", name: "Tap", memberPwVersion: 3 });
    await startSession([
      { role: "envAdmin", scopeId: "env-bar", v: 0 },
      { role: "member", scopeId: "env-tap", v: 3 },
    ]);

    const put = await putEnvironment("env-bar", { adminPassword: "bar-admin-pass-1" });
    const { readSession } = await import("@/lib/auth/session");
    const grants = (await readSession())!.grants;

    expect(put.status).toBe(200);
    expect(grants).toEqual(
      expect.arrayContaining([
        { role: "envAdmin", scopeId: "env-bar", v: 1 },
        { role: "member", scopeId: "env-tap", v: 3 },
      ]),
    );
    expect(grants).toHaveLength(2);
  });

  it("trade admin can still rename the trade", async () => {
    await startSession([{ role: "envAdmin", scopeId: "env-bar", v: 0 }]);

    const res = await putEnvironment("env-bar", { name: "Bar 2" });

    expect(res.status).toBe(200);
    expect(store.environments[0].name).toBe("Bar 2");
  });

  it("a duplicate password is rejected with 'password already in use' (409)", async () => {
    store.environments[0].memberPasswordHash = (await import("@/lib/auth/passwords")).hashPassword("shared-pass-123");
    await startSession([{ role: "global", scopeId: null, v: 0 }]);

    const res = await putFestival("fest-1", { adminPassword: "shared-pass-123" });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.message).toBe("password already in use");
  });
});
