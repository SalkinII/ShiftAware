import { invalidateCache } from "./invalidateCache";

export type CacheScope =
  | "shifts"
  | "assignments"
  | "templates"
  | "preferences"
  | "registrations";

/** Cache key for shifts filtered by environment. */
export function getShiftsCacheKey(environmentId?: string): string {
  return environmentId ? `shifts:event:${environmentId}` : "shifts";
}

/**
 * Invalidate environment-scoped cached data.
 * Components listening on `shiftaware:cache-invalidate` refetch matching keys.
 */
export function invalidateEventCache(environmentId: string, ...scopes: CacheScope[]) {
  const keys: string[] = [];
  for (const scope of scopes) {
    keys.push(scope, `${scope}:*`, `${scope}:event:${environmentId}`);
  }
  invalidateCache(...keys);
}
