/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const configRepo = vi.hoisted(() => ({ getConfig: vi.fn(), upsertConfig: vi.fn() }));
const envRepo = vi.hoisted(() => ({ findById: vi.fn() }));
const access = vi.hoisted(() => ({
  requireAccess: vi.fn(async () => ({
    grants: [],
    accessibleEnvironmentIds: "all",
    accessibleFestivalIds: "all",
    roleIn: () => "envAdmin",
  })),
}));

vi.mock("@/lib/db", () => ({
  prisma: { environment: { findUnique: vi.fn(async () => ({ status: "PLANNING" })) } },
}));
vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));
vi.mock("@/lib/repositories/environment-config.repository", () => ({
  EnvironmentConfigRepository: class {
    getConfig = configRepo.getConfig;
    upsertConfig = configRepo.upsertConfig;
  },
}));
vi.mock("@/lib/repositories/environment.repository", () => ({
  EnvironmentRepository: class {
    findById = envRepo.findById;
  },
}));
vi.mock("@/lib/utils/audit", () => ({ createAuditLog: vi.fn(async () => ({})) }));

const put = async (body: Record<string, unknown>) => {
  const { PUT } = await import("@/app/api/environments/[id]/config/route");
  return PUT(
    new Request("http://localhost/api/environments/env-1/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "env-1" }) },
  );
};

describe("PUT /api/environments/[id]/config weights", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configRepo.upsertConfig.mockResolvedValue({ id: "cfg-1" });
  });

  it("stores the default weights when the body omits algorithmWeights", async () => {
    const res = await put({ minShiftsPerPerson: 2, balanceThresholds: {}, allocationRules: [] });

    expect(res.status).toBe(200);
    expect(configRepo.upsertConfig).toHaveBeenCalledWith(
      "env-1",
      expect.objectContaining({ algorithmWeights: { preferenceMatch: 0.7, workloadFairness: 0.3 } }),
    );
  });

  it("stores the default weights when the body sends an empty weights object", async () => {
    const res = await put({ minShiftsPerPerson: 2, algorithmWeights: {} });

    expect(res.status).toBe(200);
    expect(configRepo.upsertConfig).toHaveBeenCalledWith(
      "env-1",
      expect.objectContaining({ algorithmWeights: { preferenceMatch: 0.7, workloadFairness: 0.3 } }),
    );
  });

  it("keeps the sent weights and the settings page's slider positions", async () => {
    const weights = { preferenceMatch: 0.9, workloadFairness: 0.1, _uiFairness: 50, _uiPreferences: 70 };
    const res = await put({ minShiftsPerPerson: 2, algorithmWeights: weights });

    expect(res.status).toBe(200);
    expect(configRepo.upsertConfig).toHaveBeenCalledWith(
      "env-1",
      expect.objectContaining({ algorithmWeights: weights }),
    );
  });

  it("fills a missing factor from the default", async () => {
    const res = await put({ minShiftsPerPerson: 2, algorithmWeights: { preferenceMatch: 0.9 } });

    expect(res.status).toBe(200);
    expect(configRepo.upsertConfig).toHaveBeenCalledWith(
      "env-1",
      expect.objectContaining({ algorithmWeights: { preferenceMatch: 0.9, workloadFairness: 0.3 } }),
    );
  });
});
