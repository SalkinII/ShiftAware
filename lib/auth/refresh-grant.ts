import { addGrant, readSession, writeSession } from "@/lib/auth/session";
import type { Grant } from "@/lib/auth/types";

export type GrantScope = { festivalId: string } | { environmentId: string; kind: "admin" | "member" };

// Keeps an admin signed in after they changed the password of their own grant:
// rewrites that one grant with the new version and leaves every other grant as it is.
export async function refreshOwnGrant(scope: GrantScope, newVersion: number): Promise<void> {
  const session = await readSession();
  if (!session) return;

  const target: Pick<Grant, "role" | "scopeId"> =
    "festivalId" in scope
      ? { role: "festivalAdmin", scopeId: scope.festivalId }
      : { role: scope.kind === "admin" ? "envAdmin" : "member", scopeId: scope.environmentId };

  const held = session.grants.some((g) => g.role === target.role && g.scopeId === target.scopeId);
  if (!held) return;

  await writeSession(addGrant(session.grants, { ...target, v: newVersion }));
}
