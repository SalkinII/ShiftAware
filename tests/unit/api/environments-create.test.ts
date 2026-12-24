/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const envRepo = vi.hoisted(() => ({ createWithConfig: vi.fn(), findById: vi.fn(), updateWithVersions: vi.fn() }));
const festivalRepo = vi.hoisted(() => ({ findById: vi.fn() }));
const db = vi.hoisted(() => ({
  prisma: {
    auditLog: { create: vi.fn() },
    environment: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => db);
const access = vi.hoisted(() => ({
  requireAccess: vi.fn(async () => ({
    grants: [],
    accessibleEnvironmentIds: "all",
    accessibleFestivalIds: "all",
    roleIn: () => "festivalAdmin",
  })),
}));
vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/repositories/environment.repository", () => ({
  EnvironmentRepository: class {
    createWithConfig = envRepo.createWithConfig;
    findById = envRepo.findById;
    updateWithVersions = envRepo.updateWithVersions;
  },
}));
vi.mock("@/lib/repositories/festival.repository", () => ({
  FestivalRepository: class {
    findById = festivalRepo.findById;
  },
}));

const request = (body: Record<string, unknown>) =>
  new Request("http://localhost/api/environments", { method: "POST", body: JSON.stringify(body) });
const valid = { name: "Bar", startDate: "2026-06-20", endDate: "2026-06-24", festivalId: "fest-1" };

describe("POST /api/environments (festival scope)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    festivalRepo.findById.mockResolvedValue({
      id: "fest-1",
      name: "Starlight",
      startDate: new Date("2026-06-20"),
      endDate: new Date("2026-06-24"),
    });
    envRepo.createWithConfig.mockResolvedValue({ id: "env-1" });
    db.prisma.environment.findUnique.mockResolvedValue({ id: "env-1" });
  });

  it("rejects a missing festivalId", async () => {
    const { POST } = await import("@/app/api/environments/route");
    const { festivalId: _omitted, ...withoutFestival } = valid;

    const res = await POST(request(withoutFestival));

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("Festival is required");
    expect(envRepo.createWithConfig).not.toHaveBeenCalled();
  });

  it("rejects an unknown festivalId with a clear 400, not a foreign-key error", async () => {
    festivalRepo.findById.mockResolvedValue(null);
    const { POST } = await import("@/app/api/environments/route");

    const res = await POST(request(valid));

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("Festival not found");
    expect(envRepo.createWithConfig).not.toHaveBeenCalled();
  });

  it("creates the environment inside the given festival", async () => {
    const { POST } = await import("@/app/api/environments/route");

    const res = await POST(request(valid));

    expect(res.status).toBe(201);
    expect(envRepo.createWithConfig).toHaveBeenCalledWith(
      expect.objectContaining({ festivalId: "fest-1" }),
      expect.anything(),
    );
  });

  it("POST without dates takes the festival dates", async () => {
    const { POST } = await import("@/app/api/environments/route");
    const { startDate: _s, endDate: _e, ...withoutDates } = valid;

    const res = await POST(request(withoutDates));

    expect(res.status).toBe(201);
    expect(envRepo.createWithConfig).toHaveBeenCalledWith(
      expect.objectContaining({ startDate: new Date("2026-06-20"), endDate: new Date("2026-06-24") }),
      expect.anything(),
    );
  });

  it("POST with a start date before the festival is 400", async () => {
    const { POST } = await import("@/app/api/environments/route");

    const res = await POST(request({ ...valid, startDate: "2026-06-19" }));

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("Start date must not be before the festival starts");
    expect(envRepo.createWithConfig).not.toHaveBeenCalled();
  });

  it("POST with one date only is checked against the festival for the other", async () => {
    const { POST } = await import("@/app/api/environments/route");

    const res = await POST(request({ name: "Bar", festivalId: "fest-1", endDate: "2026-06-25" }));

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("End date must not be after the festival ends");
  });
});

describe("PUT /api/environments/[id] (festival dates)", () => {
  const context = { params: Promise.resolve({ id: "env-1" }) };
  const put = (body: Record<string, unknown>) =>
    new Request("http://localhost/api/environments/env-1", { method: "PUT", body: JSON.stringify(body) });

  beforeEach(() => {
    vi.clearAllMocks();
    festivalRepo.findById.mockResolvedValue({
      id: "fest-1",
      name: "Starlight",
      startDate: new Date("2026-06-20"),
      endDate: new Date("2026-06-24"),
    });
    envRepo.findById.mockResolvedValue({
      id: "env-1",
      festivalId: "fest-1",
      startDate: new Date("2026-06-20"),
      endDate: new Date("2026-06-24"),
    });
    envRepo.updateWithVersions.mockResolvedValue({ record: { id: "env-1" }, versions: { admin: 0, member: 0 } });
    db.prisma.environment.findUnique.mockResolvedValue({ id: "env-1", status: "PLANNING", festivalId: "fest-1" });
  });

  it("PUT with an end date after the festival is 400", async () => {
    const { PUT } = await import("@/app/api/environments/[id]/route");

    const res = await PUT(put({ endDate: "2026-06-25" }), context);

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("End date must not be after the festival ends");
    expect(envRepo.updateWithVersions).not.toHaveBeenCalled();
  });

  it("PUT inside the festival is 200", async () => {
    const { PUT } = await import("@/app/api/environments/[id]/route");

    const res = await PUT(put({ startDate: "2026-06-21" }), context);

    expect(res.status).toBe(200);
    expect(envRepo.updateWithVersions).toHaveBeenCalled();
  });
});
