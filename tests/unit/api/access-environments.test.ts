/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// The guard declared by each route is what these tests pin: the scope it resolves and the minimum role.
// requireAccess is stubbed to deny after recording its arguments, so the handler body never runs.
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));

import { NotFoundError } from "@/lib/auth/access";

type Case = {
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  load: () => Promise<Record<string, (...args: any[]) => Promise<Response>>>;
  params: Record<string, string>;
  body?: unknown;
  scope: unknown;
  role: string;
};

const cases: Case[] = [
  { name: "assignments/preview", method: "POST", load: () => import("@/app/api/environments/[id]/assignments/preview/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "assignments/redistribute", method: "POST", load: () => import("@/app/api/environments/[id]/assignments/redistribute/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "config GET", method: "GET", load: () => import("@/app/api/environments/[id]/config/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "config PUT", method: "PUT", load: () => import("@/app/api/environments/[id]/config/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "distribution/analysis", method: "GET", load: () => import("@/app/api/environments/[id]/distribution/analysis/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "distribution/heatmap", method: "GET", load: () => import("@/app/api/environments/[id]/distribution/heatmap/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "missing-attributes", method: "GET", load: () => import("@/app/api/environments/[id]/members/[memberId]/missing-attributes/route"), params: { id: "env-bar", memberId: "member-1" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "templates GET", method: "GET", load: () => import("@/app/api/environments/[id]/templates/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "templates POST", method: "POST", load: () => import("@/app/api/environments/[id]/templates/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "templates/[templateId] DELETE", method: "DELETE", load: () => import("@/app/api/environments/[id]/templates/[templateId]/route"), params: { id: "env-bar", templateId: "tpl-1" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "templates/reorder PATCH", method: "PATCH", load: () => import("@/app/api/environments/[id]/templates/reorder/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "transition POST", method: "POST", load: () => import("@/app/api/environments/[id]/transition/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "environment GET", method: "GET", load: () => import("@/app/api/environments/[id]/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "environment PUT", method: "PUT", load: () => import("@/app/api/environments/[id]/route"), params: { id: "env-bar" }, body: { name: "Bar" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "environment DELETE", method: "DELETE", load: () => import("@/app/api/environments/[id]/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "festivalAdmin" },
  { name: "environments POST", method: "POST", load: () => import("@/app/api/environments/route"), params: {}, body: { festivalId: "fest-1", name: "Gate" }, scope: { festivalId: "fest-1" }, role: "festivalAdmin" },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("environment-scoped route guards", () => {
  it.each(cases)("$name declares $role on its scope", async (c) => {
    access.requireAccess.mockRejectedValueOnce(new NotFoundError());
    const route = (await c.load())[c.method];

    const res = await route(
      new Request("http://localhost/api/environments/env-bar", {
        method: c.method,
        headers: { "Content-Type": "application/json" },
        body: c.body === undefined ? undefined : JSON.stringify(c.body),
      }),
      { params: Promise.resolve(c.params) },
    );

    expect(access.requireAccess).toHaveBeenCalledWith(c.scope, c.role);
    expect(res.status).toBe(404);
  });
});
