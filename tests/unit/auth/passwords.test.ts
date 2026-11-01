/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  festivals: [] as Array<Record<string, unknown>>,
  environments: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    festival: { findMany: vi.fn(async () => db.festivals) },
    environment: { findMany: vi.fn(async () => db.environments) },
  },
}));

import {
  assertPasswordAvailable,
  findGrantsForPassword,
  hashPassword,
  PasswordInUseError,
  PasswordTooShortError,
  verifyPassword,
} from "@/lib/auth/passwords";

const barMemberHash = hashPassword("bar-member-pass");

beforeEach(() => {
  db.festivals = [];
  db.environments = [];
  vi.stubEnv("ADMIN_PASSWORD_HASH", "");
  vi.stubEnv("ADMIN_PASSWORD", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("passwords", () => {
  it("hash then verify succeeds", () => {
    const stored = hashPassword("correct horse");

    expect(verifyPassword("correct horse", stored)).toBe(true);
  });

  it("verify rejects a wrong password and a malformed stored value", () => {
    const stored = hashPassword("correct horse");

    expect(verifyPassword("wrong horse", stored)).toBe(false);
    expect(verifyPassword("correct horse", "not-a-hash")).toBe(false);
  });

  it("rejects fewer than 8 characters", async () => {
    await expect(assertPasswordAvailable("short")).rejects.toBeInstanceOf(PasswordTooShortError);
  });

  it("rejects a password equal to the global admin password", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "global-admin-pass");

    await expect(assertPasswordAvailable("global-admin-pass")).rejects.toBeInstanceOf(
      PasswordInUseError,
    );
  });

  it("rejects a password already used by another trade", async () => {
    db.environments = [
      { id: "env-bar", adminPasswordHash: null, memberPasswordHash: barMemberHash },
    ];

    await expect(
      assertPasswordAvailable("bar-member-pass", { environmentId: "env-stage", kind: "member" }),
    ).rejects.toBeInstanceOf(PasswordInUseError);
  });

  it("allows re-setting a scope's own current password", async () => {
    db.environments = [
      { id: "env-bar", adminPasswordHash: null, memberPasswordHash: barMemberHash },
    ];

    await expect(
      assertPasswordAvailable("bar-member-pass", { environmentId: "env-bar", kind: "member" }),
    ).resolves.toBeUndefined();
  });

  it("findGrantsForPassword returns the member grant for a trade member password", async () => {
    db.environments = [
      {
        id: "env-bar",
        adminPasswordHash: null,
        adminPwVersion: 0,
        memberPasswordHash: barMemberHash,
        memberPwVersion: 2,
      },
    ];

    expect(await findGrantsForPassword("bar-member-pass")).toEqual([
      { role: "member", scopeId: "env-bar", v: 2 },
    ]);
  });

  it("returns global first when a duplicate exists", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "duplicate-pass");
    db.festivals = [
      { id: "fest-1", adminPasswordHash: hashPassword("duplicate-pass"), adminPwVersion: 1 },
    ];

    const grants = await findGrantsForPassword("duplicate-pass");

    expect(grants.map((grant) => grant.role)).toEqual(["global", "festivalAdmin"]);
  });

  it("a null hash matches nothing", async () => {
    db.festivals = [{ id: "fest-1", adminPasswordHash: null, adminPwVersion: 0 }];
    db.environments = [
      { id: "env-bar", adminPasswordHash: null, adminPwVersion: 0, memberPasswordHash: null, memberPwVersion: 0 },
    ];

    expect(await findGrantsForPassword("anything-long")).toEqual([]);
    await expect(assertPasswordAvailable("anything-long")).resolves.toBeUndefined();
  });
});
