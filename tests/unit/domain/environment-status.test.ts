/**
 * @vitest-environment node
 */
import { describe, it, expect, vi } from "vitest";
import { assertEnvironmentStatusAllows, StatusGuardError, canRunAlgorithm } from "@/lib/domain/environment-status";

vi.mock("@/lib/db", () => ({
  prisma: { environment: { findUnique: vi.fn() } },
}));

describe("assertEnvironmentStatusAllows", () => {
  it("throws StatusGuardError when action not allowed", async () => {
    const { prisma } = await import("@/lib/db");
    vi.mocked(prisma.environment.findUnique).mockResolvedValue({ status: "PLANNING" } as any);
    await expect(assertEnvironmentStatusAllows("evt-1", "ASSIGNMENT_ALGORITHM"))
      .rejects.toThrow(StatusGuardError);
  });

  it("resolves when action is allowed", async () => {
    const { prisma } = await import("@/lib/db");
    vi.mocked(prisma.environment.findUnique).mockResolvedValue({ status: "ASSIGNING" } as any);
    await expect(assertEnvironmentStatusAllows("evt-1", "ASSIGNMENT_ALGORITHM"))
      .resolves.toBeUndefined();
  });

  it("throws StatusGuardError when event not found", async () => {
    const { prisma } = await import("@/lib/db");
    vi.mocked(prisma.environment.findUnique).mockResolvedValue(null);
    await expect(assertEnvironmentStatusAllows("evt-1", "SHIFT_MUTATE"))
      .rejects.toThrow(StatusGuardError);
  });
});

describe("canRunAlgorithm", () => {
  it("returns true for ASSIGNING status", () => {
    expect(canRunAlgorithm("ASSIGNING")).toBe(true);
  });
  it("returns false for PLANNING status", () => {
    expect(canRunAlgorithm("PLANNING")).toBe(false);
  });
});
