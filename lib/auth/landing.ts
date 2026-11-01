import type { Grant, GrantRole } from "@/lib/auth/types";

const RANK: Record<GrantRole, number> = {
  member: 1,
  envAdmin: 2,
  festivalAdmin: 3,
  global: 4,
};

const LANDING: Record<GrantRole, string> = {
  global: "/admin/setup",
  festivalAdmin: "/admin/setup",
  envAdmin: "/admin/shifts/schedule",
  member: "/app/identity",
};

// The page a session lands on: the one for its strongest grant.
export function landingPath(grants: Grant[]): string {
  if (grants.length === 0) return "/login";
  const strongest = grants.reduce((best, grant) => (RANK[grant.role] > RANK[best.role] ? grant : best));
  return LANDING[strongest.role];
}
