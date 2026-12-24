import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/db";
import type { Grant } from "@/lib/auth/types";

const MIN_PASSWORD_LENGTH = 8;

export class PasswordTooShortError extends Error {
  constructor() {
    super(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    this.name = "PasswordTooShortError";
  }
}

export class PasswordInUseError extends Error {
  constructor() {
    super("password already in use");
    this.name = "PasswordInUseError";
  }
}

type IgnoredSlot = { festivalId?: string; environmentId?: string; kind?: "admin" | "member" };

export function hashPassword(plain: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(plain, salt, 64).toString("hex")}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  if (!stored.includes(":")) return false;
  const [salt, key] = stored.split(":");
  const hashedInput = scryptSync(plain, salt, 64).toString("hex");
  if (hashedInput.length !== key.length) return false;
  return timingSafeEqual(Buffer.from(key), Buffer.from(hashedInput));
}

// The global admin password lives in the environment, not in the database.
export function verifyGlobalAdmin(plain: string): boolean {
  const adminHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (adminHash) return verifyPassword(plain, adminHash);
  const adminPassword = process.env.ADMIN_PASSWORD?.trim();
  if (!adminPassword) return false;
  console.warn("Using plain-text ADMIN_PASSWORD. Set ADMIN_PASSWORD_HASH for production.");
  return plain === adminPassword;
}

export async function assertPasswordAvailable(plain: string, ignore: IgnoredSlot = {}): Promise<void> {
  if (plain.length < MIN_PASSWORD_LENGTH) throw new PasswordTooShortError();
  if (verifyGlobalAdmin(plain)) throw new PasswordInUseError();

  const festivals = await prisma.festival.findMany({
    where: { adminPasswordHash: { not: null } },
    select: { id: true, adminPasswordHash: true },
  });
  for (const festival of festivals) {
    if (festival.id === ignore.festivalId) continue;
    if (festival.adminPasswordHash && verifyPassword(plain, festival.adminPasswordHash)) {
      throw new PasswordInUseError();
    }
  }

  const environments = await prisma.environment.findMany({
    where: { OR: [{ adminPasswordHash: { not: null } }, { memberPasswordHash: { not: null } }] },
    select: { id: true, adminPasswordHash: true, memberPasswordHash: true },
  });
  for (const environment of environments) {
    const isOwnSlot = (kind: "admin" | "member") =>
      environment.id === ignore.environmentId && (ignore.kind ?? kind) === kind;
    if (
      environment.adminPasswordHash &&
      !isOwnSlot("admin") &&
      verifyPassword(plain, environment.adminPasswordHash)
    ) {
      throw new PasswordInUseError();
    }
    if (
      environment.memberPasswordHash &&
      !isOwnSlot("member") &&
      verifyPassword(plain, environment.memberPasswordHash)
    ) {
      throw new PasswordInUseError();
    }
  }
}

export async function findGrantsForPassword(plain: string): Promise<Grant[]> {
  const grants: Grant[] = [];
  if (verifyGlobalAdmin(plain)) grants.push({ role: "global", scopeId: null, v: 0 });

  const festivals = await prisma.festival.findMany({
    where: { adminPasswordHash: { not: null } },
    select: { id: true, adminPasswordHash: true, adminPwVersion: true },
    orderBy: { id: "asc" },
  });
  for (const festival of festivals) {
    if (festival.adminPasswordHash && verifyPassword(plain, festival.adminPasswordHash)) {
      grants.push({ role: "festivalAdmin", scopeId: festival.id, v: festival.adminPwVersion });
    }
  }

  const environments = await prisma.environment.findMany({
    where: { OR: [{ adminPasswordHash: { not: null } }, { memberPasswordHash: { not: null } }] },
    select: {
      id: true,
      adminPasswordHash: true,
      adminPwVersion: true,
      memberPasswordHash: true,
      memberPwVersion: true,
    },
    orderBy: { id: "asc" },
  });
  for (const environment of environments) {
    if (environment.adminPasswordHash && verifyPassword(plain, environment.adminPasswordHash)) {
      grants.push({ role: "envAdmin", scopeId: environment.id, v: environment.adminPwVersion });
    }
  }
  for (const environment of environments) {
    if (environment.memberPasswordHash && verifyPassword(plain, environment.memberPasswordHash)) {
      grants.push({ role: "member", scopeId: environment.id, v: environment.memberPwVersion });
    }
  }
  return grants;
}
