/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// The session context the guards see. roles maps environment ids to the role held there.
const access = vi.hoisted(() => ({
  requireAccess: vi.fn(),
  roles: {} as Record<string, string>,
  global: false,
}));
const db = vi.hoisted(() => ({
  registrationFindMany: vi.fn(),
  registrationCount: vi.fn(),
}));
const repos = vi.hoisted(() => ({
  findByAlias: vi.fn(),
  create: vi.fn(),
  findExistingById: vi.fn(),
  createRegistration: vi.fn(),
  findRegistration: vi.fn(),
  findForEnvironment: vi.fn(),
  searchPool: vi.fn(),
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    environmentRegistration: {
      findMany: db.registrationFindMany,
      count: db.registrationCount,
    },
  },
}));
vi.mock("@/lib/utils/audit", () => ({ createAuditLog: vi.fn() }));
vi.mock("@/lib/repositories/team-member.repository", () => ({
  TeamMemberRepository: class {
    findByAlias = repos.findByAlias;
    create = repos.create;
    findExistingById = repos.findExistingById;
    findForEnvironment = repos.findForEnvironment;
    searchPool = repos.searchPool;
    findById = vi.fn(async () => ({ id: "m-1" }));
    findByIdWithRelations = vi.fn(async () => ({ id: "m-1" }));
    update = vi.fn(async () => ({ id: "m-1" }));
    findAll = vi.fn(async () => []);
  },
}));
vi.mock("@/lib/repositories/environment-registration.repository", () => ({
  EnvironmentRegistrationRepository: class {
    createRegistration = repos.createRegistration;
    findRegistration = repos.findRegistration;
    deleteRegistrationWithCleanup = vi.fn();
    getRegistration = vi.fn();
    updateRegistration = vi.fn();
    listRegistrations = vi.fn(async () => []);
  },
}));
vi.mock("@/lib/repositories/environment.repository", () => ({
  EnvironmentRepository: class {
    findById = vi.fn(async () => ({ id: "env-bar", festivalId: "fest-1" }));
  },
}));

// A session context: the roles held per environment, and whether the global grant is held.
function context() {
  return {
    grants: [],
    accessibleEnvironmentIds: [],
    accessibleFestivalIds: [],
    roleIn: (scope: unknown) => {
      if (scope === "global") return access.global ? "global" : null;
      if (scope === "session") return null;
      const environmentId = (scope as { environmentId?: string }).environmentId;
      return environmentId ? (access.roles[environmentId] ?? null) : null;
    },
  };
}

type Case = {
  name: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  load: () => Promise<Record<string, (...args: any[]) => Promise<Response>>>;
  params: Record<string, string>;
  body?: unknown;
  scope: unknown;
  role: string;
};

const cases: Case[] = [
  { name: "members/[id] GET", method: "GET", load: () => import("@/app/api/members/[id]/route"), params: { id: "m-1" }, scope: "session", role: "any" },
  { name: "members/[id] PUT", method: "PUT", load: () => import("@/app/api/members/[id]/route"), params: { id: "m-1" }, body: { alias: "x" }, scope: "session", role: "any" },
  { name: "members/[id] DELETE", method: "DELETE", load: () => import("@/app/api/members/[id]/route"), params: { id: "m-1" }, scope: "session", role: "any" },
  { name: "members/[id]/attributes GET", method: "GET", load: () => import("@/app/api/members/[id]/attributes/route"), params: { id: "m-1" }, scope: "session", role: "any" },
  { name: "members/[id]/attributes POST", method: "POST", load: () => import("@/app/api/members/[id]/attributes/route"), params: { id: "m-1" }, body: {}, scope: "session", role: "any" },
  { name: "members/[id]/permanent DELETE", method: "DELETE", load: () => import("@/app/api/members/[id]/permanent/route"), params: { id: "m-1" }, scope: "global", role: "global" },
  { name: "members POST", method: "POST", load: () => import("@/app/api/members/route"), params: {}, body: { environmentId: "env-bar", alias: "x" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "registrations GET", method: "GET", load: () => import("@/app/api/environments/[id]/registrations/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "registrations POST", method: "POST", load: () => import("@/app/api/environments/[id]/registrations/route"), params: { id: "env-bar" }, body: {}, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "registrations/[memberId] GET", method: "GET", load: () => import("@/app/api/environments/[id]/registrations/[memberId]/route"), params: { id: "env-bar", memberId: "m-1" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "registrations/[memberId] PUT", method: "PUT", load: () => import("@/app/api/environments/[id]/registrations/[memberId]/route"), params: { id: "env-bar", memberId: "m-1" }, body: {}, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "registrations/[memberId] DELETE", method: "DELETE", load: () => import("@/app/api/environments/[id]/registrations/[memberId]/route"), params: { id: "env-bar", memberId: "m-1" }, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "attributes GET", method: "GET", load: () => import("@/app/api/environments/[id]/attributes/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "attributes POST", method: "POST", load: () => import("@/app/api/environments/[id]/attributes/route"), params: { id: "env-bar" }, body: {}, scope: { environmentId: "env-bar" }, role: "festivalAdmin" },
  { name: "attributes/[attrId] PUT", method: "PUT", load: () => import("@/app/api/environments/[id]/attributes/[attrId]/route"), params: { id: "env-bar", attrId: "a-1" }, body: {}, scope: { environmentId: "env-bar" }, role: "festivalAdmin" },
  { name: "attributes/[attrId] DELETE", method: "DELETE", load: () => import("@/app/api/environments/[id]/attributes/[attrId]/route"), params: { id: "env-bar", attrId: "a-1" }, scope: { environmentId: "env-bar" }, role: "festivalAdmin" },
  { name: "attribute-requirements GET", method: "GET", load: () => import("@/app/api/environments/[id]/attribute-requirements/route"), params: { id: "env-bar" }, scope: { environmentId: "env-bar" }, role: "member" },
  { name: "attribute-requirements POST", method: "POST", load: () => import("@/app/api/environments/[id]/attribute-requirements/route"), params: { id: "env-bar" }, body: {}, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "attribute-requirements DELETE", method: "DELETE", load: () => import("@/app/api/environments/[id]/attribute-requirements/route"), params: { id: "env-bar" }, body: {}, scope: { environmentId: "env-bar" }, role: "envAdmin" },
  { name: "festival attribute-definitions GET", method: "GET", load: () => import("@/app/api/festivals/[id]/attribute-definitions/route"), params: { id: "fest-1" }, scope: { festivalId: "fest-1" }, role: "member" },
];

function request(method: string, body?: unknown) {
  return new Request("http://localhost/api/x", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  access.roles = {};
  access.global = false;
  access.requireAccess.mockImplementation(async () => context());
  db.registrationFindMany.mockResolvedValue([]);
  db.registrationCount.mockResolvedValue(0);
  repos.findByAlias.mockResolvedValue(null);
  repos.create.mockResolvedValue({ id: "m-1" });
  repos.findExistingById.mockResolvedValue({ id: "m-1", alias: "old" });
  repos.createRegistration.mockResolvedValue({ id: "reg-1" });
  repos.findRegistration.mockResolvedValue(null);
  repos.findForEnvironment.mockResolvedValue([]);
  repos.searchPool.mockImplementation(async (_text: string, limit: number) =>
    Array.from({ length: 25 }, (_, i) => ({ id: `m-${i}`, alias: `Max${i}` })).slice(0, limit));
});

describe("route guard declarations", () => {
  it.each(cases)("$name declares $role on its scope", async (c) => {
    access.requireAccess.mockRejectedValueOnce(new (await import("@/lib/auth/access")).NotFoundError());
    const route = (await c.load())[c.method];

    const res = await route(request(c.method, c.body), { params: Promise.resolve(c.params) });

    expect(access.requireAccess).toHaveBeenCalledWith(c.scope, c.role);
    expect(res.status).toBe(404);
  });
});

describe("members", () => {
  it("member list without environmentId is 400 for a session without the global grant", async () => {
    const { GET } = await import("@/app/api/members/route");

    const res = await GET(new Request("http://localhost/api/members"), undefined);

    expect(res.status).toBe(400);
  });

  it("member list in another trade is 404", async () => {
    access.roles = { "env-bar": "member" };
    const { GET } = await import("@/app/api/members/route");

    const res = await GET(new Request("http://localhost/api/members?environmentId=env-other"), undefined);

    expect(res.status).toBe(404);
  });

  it("a member grant cannot list unregistered members", async () => {
    access.roles = { "env-a": "member" };
    const { GET } = await import("@/app/api/members/route");

    const res = await GET(new Request("http://localhost/api/members?environmentId=env-a&includeUnregistered=true"), undefined);

    expect(res.status).toBe(200);
    expect(repos.findForEnvironment).toHaveBeenCalledWith("env-a", { search: null });
  });

  it("pool search needs an admin role in the trade (403 for a member)", async () => {
    access.roles = { "env-a": "member" };
    const { GET } = await import("@/app/api/members/route");

    const res = await GET(new Request("http://localhost/api/members?environmentId=env-a&pool=max"), undefined);

    expect(res.status).toBe(403);
    expect(repos.searchPool).not.toHaveBeenCalled();
  });

  it("pool search with one character is 400", async () => {
    access.roles = { "env-a": "envAdmin" };
    const { GET } = await import("@/app/api/members/route");

    const res = await GET(new Request("http://localhost/api/members?environmentId=env-a&pool=%20m%20"), undefined);

    expect(res.status).toBe(400);
    expect(repos.searchPool).not.toHaveBeenCalled();
  });

  it("pool search returns id and alias only, at most 20", async () => {
    access.roles = { "env-a": "envAdmin" };
    const { GET } = await import("@/app/api/members/route");

    const res = await GET(new Request("http://localhost/api/members?environmentId=env-a&pool=max"), undefined);
    const rows = (await res.json()).data;

    expect(res.status).toBe(200);
    expect(rows).toHaveLength(20);
    expect(Object.keys(rows[0])).toEqual(["id", "alias"]);
  });

  it("POST /api/members registers the new member in the given trade", async () => {
    access.roles = { "env-bar": "envAdmin" };
    const { POST } = await import("@/app/api/members/route");

    const res = await POST(request("POST", { environmentId: "env-bar", alias: "Ann", avatarId: "🦊", capabilities: ["TEAM_MEMBER"] }), undefined);

    expect(res.status).toBe(201);
    expect(repos.createRegistration).toHaveBeenCalledWith("env-bar", "m-1", "REGISTERED");
  });

  it("POST /api/members without environmentId is 400", async () => {
    const { POST } = await import("@/app/api/members/route");

    const res = await POST(request("POST", { alias: "Ann" }), undefined);

    expect(res.status).toBe(400);
  });

  it("a trade admin of A cannot edit a member registered only in B (404)", async () => {
    access.roles = { "env-a": "envAdmin" };
    db.registrationFindMany.mockResolvedValue([{ environmentId: "env-b" }]);
    const { PUT } = await import("@/app/api/members/[id]/route");

    const res = await PUT(request("PUT", { alias: "New" }), { params: Promise.resolve({ id: "m-1" }) });

    expect(res.status).toBe(404);
    expect(repos.findExistingById).not.toHaveBeenCalled();
  });
});

describe("registrations", () => {
  it("a member grant registers only a profile that has no registration yet", async () => {
    access.roles = { "env-bar": "member" };
    db.registrationCount.mockResolvedValue(1);
    const { POST } = await import("@/app/api/environments/[id]/registrations/route");

    const res = await POST(request("POST", { memberId: "cmabcdefghijklmnopqrstuvw", status: "REGISTERED" }), {
      params: Promise.resolve({ id: "env-bar" }),
    });

    expect(res.status).toBe(403);
    expect(repos.createRegistration).not.toHaveBeenCalled();
  });
});

describe("retired routes", () => {
  it("the joinable-environments route no longer exists", () => {
    expect(existsSync(resolve(process.cwd(), "app/api/members/[id]/joinable-environments/route.ts"))).toBe(false);
  });
});
