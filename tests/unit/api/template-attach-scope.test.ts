/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// A trade can attach the library templates of its own festival and the global templates, and no others.
// The ids are cuid-shaped: the assignment schema validates them as cuids.
const CUID_FEST_1 = "ctemplatefest1000000000";
const CUID_FEST_2 = "ctemplatefest2000000000";
const CUID_GLOBAL = "ctemplateglobal000000000";
const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));
const env = vi.hoisted(() => ({ findById: vi.fn() }));
const templates = vi.hoisted(() => ({ findById: vi.fn() }));
const meta = vi.hoisted(() => ({
  findEventTemplate: vi.fn(),
  assignTemplate: vi.fn(),
  listEventTemplates: vi.fn(),
}));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/repositories/environment.repository", () => ({
  EnvironmentRepository: class {
    findById = env.findById;
  },
}));
vi.mock("@/lib/repositories/environment-metadata.repository", () => ({
  EnvironmentMetadataRepository: class {
    findEventTemplate = meta.findEventTemplate;
    assignTemplate = meta.assignTemplate;
    listEventTemplates = meta.listEventTemplates;
  },
}));
vi.mock("@/lib/repositories/shift-template.repository", () => ({
  ShiftTemplateRepository: class {
    findById = templates.findById;
  },
}));

const post = (templateId: string) =>
  new Request("http://localhost/api/environments/env-bar/templates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ templateId }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  access.requireAccess.mockImplementation(async () => ({
    grants: [],
    accessibleEnvironmentIds: ["env-bar"],
    accessibleFestivalIds: ["fest-1"],
    roleIn: () => "envAdmin",
  }));
  env.findById.mockResolvedValue({ id: "env-bar", festivalId: "fest-1" });
  meta.findEventTemplate.mockResolvedValue(null);
  meta.assignTemplate.mockResolvedValue({ environmentId: "env-bar", templateId: "t" });
});

describe("POST /api/environments/[id]/templates", () => {
  const context = { params: Promise.resolve({ id: "env-bar" }) };

  it("refuses a template of another festival", async () => {
    templates.findById.mockResolvedValue({ id: CUID_FEST_2, festivalId: "fest-2" });
    const { POST } = await import("@/app/api/environments/[id]/templates/route");

    const res = await POST(post(CUID_FEST_2), context);

    expect(res.status).toBe(404);
    expect(meta.assignTemplate).not.toHaveBeenCalled();
  });

  it("attaches a template of the trade's festival", async () => {
    templates.findById.mockResolvedValue({ id: CUID_FEST_1, festivalId: "fest-1" });
    const { POST } = await import("@/app/api/environments/[id]/templates/route");

    const res = await POST(post(CUID_FEST_1), context);

    expect(res.status).toBe(201);
    expect(meta.assignTemplate).toHaveBeenCalledWith("env-bar", CUID_FEST_1);
  });

  it("attaches a global template", async () => {
    templates.findById.mockResolvedValue({ id: CUID_GLOBAL, festivalId: null });
    const { POST } = await import("@/app/api/environments/[id]/templates/route");

    const res = await POST(post(CUID_GLOBAL), context);

    expect(res.status).toBe(201);
  });
});
