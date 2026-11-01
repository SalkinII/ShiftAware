import { prisma } from "@/lib/db";
import { clearSession, readSession, writeSession } from "@/lib/auth/session";
import type { Grant, GrantRole } from "@/lib/auth/types";

export type Scope = { environmentId: string } | { festivalId: string } | "global" | "session";

export type AccessContext = {
  grants: Grant[];
  accessibleEnvironmentIds: string[] | "all";
  accessibleFestivalIds: string[] | "all";
  roleIn(scope: Scope): GrantRole | null;
};

export class UnauthorizedError extends Error {
  constructor(message = "Unauthorized") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends Error {
  constructor(message = "Not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

export class BadRequestError extends Error {
  constructor(message = "Bad request") {
    super(message);
    this.name = "BadRequestError";
  }
}

const ROLE_RANK: Record<GrantRole, number> = {
  member: 1,
  envAdmin: 2,
  festivalAdmin: 3,
  global: 4,
};

export function roleAtLeast(role: GrantRole, minRole: GrantRole | "any"): boolean {
  return minRole === "any" || ROLE_RANK[role] >= ROLE_RANK[minRole];
}

function bestRole(roles: GrantRole[]): GrantRole | null {
  return roles.reduce<GrantRole | null>(
    (best, role) => (best === null || ROLE_RANK[role] > ROLE_RANK[best] ? role : best),
    null,
  );
}

// Loads the session, drops grants whose password version has changed, and resolves what it may reach.
export async function getAccessContext(): Promise<AccessContext> {
  const session = await readSession();
  if (!session) throw new UnauthorizedError();

  const festivalGrantIds = session.grants
    .filter((grant) => grant.role === "festivalAdmin")
    .map((grant) => grant.scopeId as string);
  const tradeGrantIds = session.grants
    .filter((grant) => grant.role === "envAdmin" || grant.role === "member")
    .map((grant) => grant.scopeId as string);

  const festivals: { id: string; adminPwVersion: number }[] = festivalGrantIds.length
    ? await prisma.festival.findMany({
        where: { id: { in: festivalGrantIds } },
        select: { id: true, adminPwVersion: true },
      })
    : [];
  const trades: {
    id: string;
    festivalId: string;
    adminPwVersion: number;
    memberPwVersion: number;
  }[] = tradeGrantIds.length
    ? await prisma.environment.findMany({
        where: { id: { in: tradeGrantIds } },
        select: { id: true, festivalId: true, adminPwVersion: true, memberPwVersion: true },
      })
    : [];

  const festivalVersion = new Map(festivals.map((festival) => [festival.id, festival.adminPwVersion]));
  const tradeById = new Map(trades.map((trade) => [trade.id, trade]));
  const current = session.grants.filter((grant) => {
    if (grant.role === "global") return true;
    if (grant.role === "festivalAdmin") return festivalVersion.get(grant.scopeId as string) === grant.v;
    const trade = tradeById.get(grant.scopeId as string);
    if (!trade) return false;
    return grant.role === "envAdmin" ? trade.adminPwVersion === grant.v : trade.memberPwVersion === grant.v;
  });

  if (current.length === 0) {
    await clearSession();
    throw new UnauthorizedError();
  }
  if (current.length !== session.grants.length) {
    await writeSession(current);
  }

  const adminFestivalIds = current
    .filter((grant) => grant.role === "festivalAdmin")
    .map((grant) => grant.scopeId as string);
  const festivalTrades: { id: string; festivalId: string }[] = adminFestivalIds.length
    ? await prisma.environment.findMany({
        where: { festivalId: { in: adminFestivalIds } },
        select: { id: true, festivalId: true },
      })
    : [];
  const festivalOfTrade = new Map<string, string>([
    ...trades.map((trade) => [trade.id, trade.festivalId] as [string, string]),
    ...festivalTrades.map((trade) => [trade.id, trade.festivalId] as [string, string]),
  ]);

  const tradeGrants = current.filter((grant) => grant.role === "envAdmin" || grant.role === "member");
  const accessibleEnvironmentIds = [
    ...new Set([
      ...tradeGrants.map((grant) => grant.scopeId as string),
      ...festivalTrades.map((trade) => trade.id),
    ]),
  ];
  const accessibleFestivalIds = [
    ...new Set([
      ...adminFestivalIds,
      ...accessibleEnvironmentIds.flatMap((id) => festivalOfTrade.get(id) ?? []),
    ]),
  ];
  const isGlobal = current.some((grant) => grant.role === "global");

  const roleIn = (scope: Scope): GrantRole | null => {
    if (scope === "session") return bestRole(current.map((grant) => grant.role));
    if (scope === "global") return isGlobal ? "global" : null;

    const roles: GrantRole[] = [];
    if ("environmentId" in scope) {
      const festivalId = festivalOfTrade.get(scope.environmentId);
      for (const grant of current) {
        if (grant.role === "global") roles.push("global");
        else if (grant.role === "festivalAdmin" && grant.scopeId === festivalId) roles.push("festivalAdmin");
        else if (grant.scopeId === scope.environmentId) roles.push(grant.role);
      }
    } else {
      for (const grant of current) {
        if (grant.role === "global") roles.push("global");
        else if (grant.role === "festivalAdmin" && grant.scopeId === scope.festivalId) roles.push("festivalAdmin");
        else if (grant.role !== "festivalAdmin" && festivalOfTrade.get(grant.scopeId as string) === scope.festivalId) {
          roles.push(grant.role);
        }
      }
    }
    return bestRole(roles);
  };

  return {
    grants: current,
    accessibleEnvironmentIds: isGlobal ? "all" : accessibleEnvironmentIds,
    accessibleFestivalIds: isGlobal ? "all" : accessibleFestivalIds,
    roleIn,
  };
}

export async function requireAccess(scope: Scope, minRole: GrantRole | "any"): Promise<AccessContext> {
  const access = await getAccessContext();
  if (scope === "session" && minRole !== "any") throw new Error("session scope requires minRole any");

  const role = access.roleIn(scope);
  if (role === null) throw scope === "global" ? new ForbiddenError() : new NotFoundError();
  if (minRole !== "any" && ROLE_RANK[role] < ROLE_RANK[minRole]) throw new ForbiddenError();
  return access;
}
