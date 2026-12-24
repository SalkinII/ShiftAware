/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Audit snapshots written before the schema relics were removed still carry type, priority, isTemplate and
// experienceLevel. The rollback must restore from named fields only, so none of those keys reach the database.
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));
const tx = vi.hoisted(() => ({
  auditLog: { create: vi.fn() },
  shift: { findUnique: vi.fn(), update: vi.fn() },
  shiftRole: { deleteMany: vi.fn(), createMany: vi.fn() },
  teamMember: { findUnique: vi.fn(), update: vi.fn() },
}));
const db = vi.hoisted(() => ({
  auditLog: { findUnique: vi.fn(), count: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({ prisma: db }));

import { POST } from "@/app/api/audit/rollback/route";

const rollback = () =>
  POST(
    new Request("http://localhost/api/audit/rollback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ auditLogId: "log-1" }),
    }),
    { params: Promise.resolve({}) },
  );

const logEntry = (entityType: string, action: string, before: object) => ({
  id: "log-1",
  userId: "u-1",
  action,
  entityType,
  entityId: "e-1",
  before,
  after: null,
  reason: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
});

beforeEach(() => {
  vi.clearAllMocks();
  access.requireAccess.mockResolvedValue({});
  db.auditLog.count.mockResolvedValue(0);
  db.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
});

describe("audit rollback with pre-migration snapshots", () => {
  it("restores a shift update without type, priority or isTemplate", async () => {
    db.auditLog.findUnique.mockResolvedValue(
      logEntry("SHIFT", "UPDATE", {
        type: "MOBILE_TEAM",
        priority: "CORE",
        isTemplate: false,
        capacity: 4,
        durationMinutes: 120,
      }),
    );
    tx.shift.findUnique.mockResolvedValue({ id: "e-1", requiredRoles: [] });

    const res = await rollback();

    expect(res.status).toBe(200);
    expect(tx.shift.update).toHaveBeenCalledTimes(1);
    const { data } = tx.shift.update.mock.calls[0][0];
    expect(data).toEqual({ capacity: 4, durationMinutes: 120 });
    for (const key of ["type", "priority", "isTemplate"]) expect(data).not.toHaveProperty(key);
  });

  it("restores a team member without experienceLevel", async () => {
    db.auditLog.findUnique.mockResolvedValue(
      logEntry("TEAM_MEMBER", "UPDATE", { alias: "Sam", experienceLevel: "VETERAN", isActive: true }),
    );
    tx.teamMember.findUnique.mockResolvedValue({ id: "e-1", alias: "Sam" });

    const res = await rollback();

    expect(res.status).toBe(200);
    expect(tx.teamMember.update).toHaveBeenCalledTimes(1);
    const { data } = tx.teamMember.update.mock.calls[0][0];
    expect(data).toMatchObject({ alias: "Sam", isActive: true });
    expect(data).not.toHaveProperty("experienceLevel");
  });
});
