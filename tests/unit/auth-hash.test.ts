import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { hashPassword } from "@/lib/auth/passwords";

vi.mock("@/lib/db", () => ({
  prisma: {
    festival: { findMany: vi.fn(async () => []) },
    environment: { findMany: vi.fn(async () => []) },
  },
}));

describe("global admin password matching", () => {
  beforeEach(() => {
    vi.stubEnv("SESSION_SECRET", "e".repeat(64));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("matches the global admin through ADMIN_PASSWORD_HASH", async () => {
    vi.stubEnv("ADMIN_PASSWORD_HASH", hashPassword("secureAdmin!"));
    vi.stubEnv("ADMIN_PASSWORD", "");
    const { findGrantsForPassword } = await import("@/lib/auth/passwords");

    expect(await findGrantsForPassword("secureAdmin!")).toEqual([{ role: "global", scopeId: null, v: 0 }]);
    expect(await findGrantsForPassword("wrongpassword")).toEqual([]);
  });

  it("falls back to plain-text ADMIN_PASSWORD with a warning", async () => {
    vi.stubEnv("ADMIN_PASSWORD_HASH", "");
    vi.stubEnv("ADMIN_PASSWORD", "plaintext123");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { findGrantsForPassword } = await import("@/lib/auth/passwords");

    expect(await findGrantsForPassword("plaintext123")).toEqual([{ role: "global", scopeId: null, v: 0 }]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("plain-text"));
    warnSpy.mockRestore();
  });

  it("USER_PASSWORD_HASH matches nothing", async () => {
    vi.stubEnv("ADMIN_PASSWORD_HASH", hashPassword("admin!"));
    vi.stubEnv("USER_PASSWORD_HASH", hashPassword("user!"));
    const { findGrantsForPassword } = await import("@/lib/auth/passwords");

    expect(await findGrantsForPassword("user!")).toEqual([]);
  });

  it("with no admin password configured, matches no global grant", async () => {
    vi.stubEnv("ADMIN_PASSWORD_HASH", "");
    vi.stubEnv("ADMIN_PASSWORD", "");
    const { findGrantsForPassword } = await import("@/lib/auth/passwords");

    expect(await findGrantsForPassword("anything-long")).toEqual([]);
  });
});
