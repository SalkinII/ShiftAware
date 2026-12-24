/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Declaration table for the assignment, swap, conflict and preference routes: each guard's scope and minimum role.
// requireAccess is stubbed to deny after recording its arguments, so no handler body runs.
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));
const db = vi.hoisted(() => ({
  assignment: { findUnique: vi.fn() },
  shift: { findUnique: vi.fn() },
  swapRequest: { findUnique: vi.fn() },
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
const allocation = vi.hoisted(() => ({ createManualAssignment: vi.fn() }));
vi.mock("@/lib/domain/allocation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/domain/allocation")>()),
  createManualAssignment: allocation.createManualAssignment,
}));

import { NotFoundError } from "@/lib/auth/access";

type Case = {
  name: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  load: () => Promise<Record<string, (...args: any[]) => Promise<Response>>>;
  url: string;
  params?: Record<string, string>;
  body?: unknown;
  scope: unknown;
  role: string;
};

const trade = { environmentId: "env-bar" };

const cases: Case[] = [
  { name: "assignments GET", method: "GET", load: () => import("@/app/api/assignments/route"), url: "http://localhost/api/assignments?environmentId=env-bar", scope: trade, role: "member" },
  { name: "assignments POST", method: "POST", load: () => import("@/app/api/assignments/route"), url: "http://localhost/api/assignments", body: { environmentId: "env-bar" }, scope: trade, role: "envAdmin" },
  { name: "assignments DELETE", method: "DELETE", load: () => import("@/app/api/assignments/route"), url: "http://localhost/api/assignments?id=a-1", scope: trade, role: "envAdmin" },
  { name: "assignments/swap POST", method: "POST", load: () => import("@/app/api/assignments/swap/route"), url: "http://localhost/api/assignments/swap", body: { assignment1Id: "a-1", assignment2Id: "a-2" }, scope: trade, role: "envAdmin" },
  { name: "conflicts/resolve POST", method: "POST", load: () => import("@/app/api/conflicts/resolve/route"), url: "http://localhost/api/conflicts/resolve", body: { conflictId: "c-1", resolution: { action: "ASSIGN", targetShiftId: "s-1" } }, scope: trade, role: "envAdmin" },
  { name: "swap-requests POST", method: "POST", load: () => import("@/app/api/swap-requests/route"), url: "http://localhost/api/swap-requests", body: { fromAssignmentId: "a-1", toShiftId: "s-1" }, scope: trade, role: "member" },
  { name: "swap-requests/[id] GET", method: "GET", load: () => import("@/app/api/swap-requests/[id]/route"), url: "http://localhost/api/swap-requests/sr-1", params: { id: "sr-1" }, scope: trade, role: "member" },
  { name: "swap-requests/[id] PUT", method: "PUT", load: () => import("@/app/api/swap-requests/[id]/route"), url: "http://localhost/api/swap-requests/sr-1", params: { id: "sr-1" }, body: { status: "APPROVED" }, scope: trade, role: "envAdmin" },
  { name: "swap-requests/[id] DELETE", method: "DELETE", load: () => import("@/app/api/swap-requests/[id]/route"), url: "http://localhost/api/swap-requests/sr-1", params: { id: "sr-1" }, scope: trade, role: "member" },
  { name: "preferences GET", method: "GET", load: () => import("@/app/api/preferences/route"), url: "http://localhost/api/preferences?shiftId=s-1", scope: "session", role: "any" },
  { name: "preferences POST", method: "POST", load: () => import("@/app/api/preferences/route"), url: "http://localhost/api/preferences", body: { shiftId: "s-1" }, scope: trade, role: "member" },
  { name: "preferences DELETE", method: "DELETE", load: () => import("@/app/api/preferences/route"), url: "http://localhost/api/preferences?teamMemberId=m-1&shiftId=s-1", scope: trade, role: "member" },
];

beforeEach(() => {
  vi.clearAllMocks();
  db.assignment.findUnique.mockResolvedValue({ shift: { environmentId: "env-bar" } });
  db.shift.findUnique.mockResolvedValue({ environmentId: "env-bar" });
  db.swapRequest.findUnique.mockResolvedValue({ toShift: { environmentId: "env-bar" } });
});

describe("assignment, swap, conflict and preference guards", () => {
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

  it("assignments list without environmentId is 400", async () => {
    const { GET } = await import("@/app/api/assignments/route");

    const res = await GET(new Request("http://localhost/api/assignments"), undefined);

    expect(res.status).toBe(400);
    expect(access.requireAccess).not.toHaveBeenCalled();
  });

  it("swap refuses two assignments from different trades as not found", async () => {
    db.assignment.findUnique
      .mockResolvedValueOnce({ shift: { environmentId: "env-bar" } })
      .mockResolvedValueOnce({ shift: { environmentId: "env-other" } });
    const { POST } = await import("@/app/api/assignments/swap/route");

    const res = await POST(
      new Request("http://localhost/api/assignments/swap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignment1Id: "a-1", assignment2Id: "a-2" }),
      }),
      undefined,
    );

    expect(res.status).toBe(404);
    expect(access.requireAccess).not.toHaveBeenCalled();
  });

  it("a trade admin of A cannot book a shift of B by sending A's id (404)", async () => {
    // The caller is envAdmin on trade A only
    access.requireAccess.mockImplementationOnce(async (scope: { environmentId?: string }) => {
      if (scope.environmentId !== "env-a") throw new NotFoundError();
      return {};
    });
    db.shift.findUnique.mockResolvedValue({ environmentId: "env-b" });
    const { POST } = await import("@/app/api/assignments/route");

    const res = await POST(
      new Request("http://localhost/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ environmentId: "env-a", assignments: [{ shiftId: "shift-in-b", teamMemberId: "m-1" }] }),
      }),
      undefined,
    );

    expect(res.status).toBe(404);
    expect(access.requireAccess).toHaveBeenCalledWith({ environmentId: "env-b" }, "envAdmin");
    expect(allocation.createManualAssignment).not.toHaveBeenCalled();
  });

  it("booking shifts of two trades in one request is 400", async () => {
    db.shift.findUnique
      .mockResolvedValueOnce({ environmentId: "env-a" })
      .mockResolvedValueOnce({ environmentId: "env-b" });
    const { POST } = await import("@/app/api/assignments/route");

    const res = await POST(
      new Request("http://localhost/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          environmentId: "env-a",
          assignments: [
            { shiftId: "shift-in-a", teamMemberId: "m-1" },
            { shiftId: "shift-in-b", teamMemberId: "m-1" },
          ],
        }),
      }),
      undefined,
    );

    expect(res.status).toBe(400);
    expect(access.requireAccess).not.toHaveBeenCalled();
    expect(allocation.createManualAssignment).not.toHaveBeenCalled();
  });
});
