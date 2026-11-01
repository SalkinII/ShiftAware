/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Declaration table for the shift, marker, template, audit and festival-creation guards. requireAccess is
// stubbed to deny after recording its arguments, so no handler body runs.
const access = vi.hoisted(() => ({ requireAccess: vi.fn(), roleIn: vi.fn() }));
const db = vi.hoisted(() => ({
  shift: { findUnique: vi.fn() },
  planMarker: { findUnique: vi.fn() },
  scheduledShift: { findUnique: vi.fn() },
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
const templates = vi.hoisted(() => ({
  findById: vi.fn(async (): Promise<{ id: string; festivalId: string | null }> => ({ id: "t-1", festivalId: "fest-1" })),
  updateWithRoles: vi.fn(),
  delete: vi.fn(),
}));
const audit = vi.hoisted(() => ({ createAuditLog: vi.fn() }));

vi.mock("@/lib/utils/audit", () => ({ createAuditLog: audit.createAuditLog }));
vi.mock("@/lib/repositories/shift-template.repository", () => ({
  ShiftTemplateRepository: class {
    findById = templates.findById;
    updateWithRoles = templates.updateWithRoles;
    create = vi.fn();
    delete = templates.delete;
    findForEvent = vi.fn();
    findGlobal = vi.fn();
  },
}));

import { NotFoundError } from "@/lib/auth/access";

type Case = {
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  load: () => Promise<Record<string, (...args: any[]) => Promise<Response>>>;
  url: string;
  params?: Record<string, string>;
  body?: unknown;
  scope: unknown;
  role: string;
};

const trade = { environmentId: "env-bar" };

const cases: Case[] = [
  { name: "shifts GET", method: "GET", load: () => import("@/app/api/shifts/route"), url: "http://localhost/api/shifts?environmentId=env-bar", scope: trade, role: "member" },
  { name: "shifts POST", method: "POST", load: () => import("@/app/api/shifts/route"), url: "http://localhost/api/shifts", body: { environmentId: "env-bar" }, scope: trade, role: "envAdmin" },
  { name: "shifts/[id] GET", method: "GET", load: () => import("@/app/api/shifts/[id]/route"), url: "http://localhost/api/shifts/s-1", params: { id: "s-1" }, scope: trade, role: "member" },
  { name: "shifts/[id] PUT", method: "PUT", load: () => import("@/app/api/shifts/[id]/route"), url: "http://localhost/api/shifts/s-1", params: { id: "s-1" }, body: {}, scope: trade, role: "envAdmin" },
  { name: "shifts/[id] DELETE", method: "DELETE", load: () => import("@/app/api/shifts/[id]/route"), url: "http://localhost/api/shifts/s-1", params: { id: "s-1" }, scope: trade, role: "envAdmin" },
  { name: "shifts/[id]/cleanup DELETE", method: "DELETE", load: () => import("@/app/api/shifts/[id]/cleanup/route"), url: "http://localhost/api/shifts/s-1/cleanup", params: { id: "s-1" }, scope: trade, role: "envAdmin" },
  { name: "shifts/from-scheduled POST", method: "POST", load: () => import("@/app/api/shifts/from-scheduled/[scheduledId]/route"), url: "http://localhost/api/shifts/from-scheduled/ss-1", params: { scheduledId: "ss-1" }, scope: trade, role: "envAdmin" },
  { name: "markers GET", method: "GET", load: () => import("@/app/api/markers/route"), url: "http://localhost/api/markers?environmentId=env-bar", scope: trade, role: "member" },
  { name: "markers POST", method: "POST", load: () => import("@/app/api/markers/route"), url: "http://localhost/api/markers", body: { environmentId: "env-bar" }, scope: trade, role: "envAdmin" },
  { name: "markers/[id] PATCH", method: "PATCH", load: () => import("@/app/api/markers/[id]/route"), url: "http://localhost/api/markers/m-1", params: { id: "m-1" }, body: {}, scope: trade, role: "envAdmin" },
  { name: "markers/[id] DELETE", method: "DELETE", load: () => import("@/app/api/markers/[id]/route"), url: "http://localhost/api/markers/m-1", params: { id: "m-1" }, scope: trade, role: "envAdmin" },
  { name: "templates/[id]/schedule POST", method: "POST", load: () => import("@/app/api/shifts/templates/[id]/schedule/route"), url: "http://localhost/api/shifts/templates/t-1/schedule", params: { id: "t-1" }, body: { environmentId: "env-bar" }, scope: trade, role: "envAdmin" },
  { name: "audit GET", method: "GET", load: () => import("@/app/api/audit/route"), url: "http://localhost/api/audit", scope: "global", role: "global" },
  { name: "audit/rollback POST", method: "POST", load: () => import("@/app/api/audit/rollback/route"), url: "http://localhost/api/audit/rollback", body: {}, scope: "global", role: "global" },
  { name: "festivals POST", method: "POST", load: () => import("@/app/api/festivals/route"), url: "http://localhost/api/festivals", body: {}, scope: "global", role: "global" },
];

beforeEach(() => {
  vi.clearAllMocks();
  access.roleIn.mockReturnValue(null);
  db.shift.findUnique.mockResolvedValue({ environmentId: "env-bar" });
  db.planMarker.findUnique.mockResolvedValue({ environmentId: "env-bar" });
  db.scheduledShift.findUnique.mockResolvedValue({ environmentId: "env-bar" });
});

describe("shift, marker, template, audit and festival guards", () => {
  it.each(cases)("$name declares $role on its scope", async (c) => {
    access.requireAccess.mockRejectedValueOnce(new NotFoundError());
    const route = (await c.load())[c.method];

    const res = await route(
      new Request(c.url, {
        method: c.method,
        headers: { "Content-Type": "application/json" },
        body: c.body === undefined ? undefined : JSON.stringify(c.body),
      }),
      { params: Promise.resolve(c.params ?? {}) },
    );

    expect(access.requireAccess).toHaveBeenCalledWith(c.scope, c.role);
    expect(res.status).toBe(404);
  });

  it("shifts list without environmentId is 400", async () => {
    const { GET } = await import("@/app/api/shifts/route");

    const res = await GET(new Request("http://localhost/api/shifts"), undefined);

    expect(res.status).toBe(400);
    expect(access.requireAccess).not.toHaveBeenCalled();
  });

  it("template list without a trade or festival is 400", async () => {
    access.requireAccess.mockImplementationOnce(async () => ({
      grants: [], accessibleEnvironmentIds: "all", accessibleFestivalIds: "all", roleIn: () => "global",
    }));
    const { GET } = await import("@/app/api/shifts/templates/route");

    const res = await GET(new Request("http://localhost/api/shifts/templates"), undefined);

    expect(res.status).toBe(400);
  });

  it("a trade admin cannot change a festival library template (403)", async () => {
    access.requireAccess.mockImplementationOnce(async () => ({
      grants: [], accessibleEnvironmentIds: ["env-bar"], accessibleFestivalIds: ["fest-1"],
      roleIn: (scope: unknown) => ((scope as { festivalId?: string }).festivalId === "fest-1" ? "envAdmin" : null),
    }));
    const { PUT } = await import("@/app/api/shifts/templates/[id]/route");

    const res = await PUT(
      new Request("http://localhost/api/shifts/templates/t-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: "t-1" }) },
    );

    expect(res.status).toBe(403);
  });

  it("a festival admin can delete a festival library template (200)", async () => {
    access.requireAccess.mockImplementationOnce(async () => ({
      grants: [], accessibleEnvironmentIds: [], accessibleFestivalIds: ["fest-1"],
      roleIn: (scope: unknown) => ((scope as { festivalId?: string }).festivalId === "fest-1" ? "festivalAdmin" : null),
    }));
    const { DELETE } = await import("@/app/api/shifts/templates/[id]/route");

    const res = await DELETE(
      new Request("http://localhost/api/shifts/templates/t-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "t-1" }) },
    );

    expect(res.status).toBe(200);
    expect(templates.delete).toHaveBeenCalledWith("t-1");
  });

  it("a trade admin cannot delete a festival library template (403)", async () => {
    access.requireAccess.mockImplementationOnce(async () => ({
      grants: [], accessibleEnvironmentIds: ["env-bar"], accessibleFestivalIds: ["fest-1"],
      roleIn: (scope: unknown) => ((scope as { festivalId?: string }).festivalId === "fest-1" ? "envAdmin" : null),
    }));
    const { DELETE } = await import("@/app/api/shifts/templates/[id]/route");

    const res = await DELETE(
      new Request("http://localhost/api/shifts/templates/t-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "t-1" }) },
    );

    expect(res.status).toBe(403);
    expect(templates.delete).not.toHaveBeenCalled();
  });

  it("a festival admin cannot delete a global template (403)", async () => {
    templates.findById.mockResolvedValueOnce({ id: "t-1", festivalId: null });
    access.requireAccess.mockImplementationOnce(async () => ({
      grants: [], accessibleEnvironmentIds: [], accessibleFestivalIds: ["fest-1"],
      roleIn: (scope: unknown) => ((scope as { festivalId?: string }).festivalId === "fest-1" ? "festivalAdmin" : null),
    }));
    const { DELETE } = await import("@/app/api/shifts/templates/[id]/route");

    const res = await DELETE(
      new Request("http://localhost/api/shifts/templates/t-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "t-1" }) },
    );

    expect(res.status).toBe(403);
    expect(templates.delete).not.toHaveBeenCalled();
  });

  it("the global admin can delete a global template (200)", async () => {
    templates.findById.mockResolvedValueOnce({ id: "t-1", festivalId: null });
    access.requireAccess.mockImplementationOnce(async () => ({
      grants: [], accessibleEnvironmentIds: "all", accessibleFestivalIds: "all", roleIn: () => "global",
    }));
    const { DELETE } = await import("@/app/api/shifts/templates/[id]/route");

    const res = await DELETE(
      new Request("http://localhost/api/shifts/templates/t-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "t-1" }) },
    );

    expect(res.status).toBe(200);
    expect(templates.delete).toHaveBeenCalledWith("t-1");
  });

  it("markers list without environmentId is 400", async () => {
    const { GET } = await import("@/app/api/markers/route");

    const res = await GET(new Request("http://localhost/api/markers"), undefined);

    expect(res.status).toBe(400);
    expect(access.requireAccess).not.toHaveBeenCalled();
  });
});
