/**
 * Single way for client code to invalidate cached reads.
 * Components listen on the `shiftaware:cache-invalidate` window event and refetch matching keys.
 */
export const CACHE_INVALIDATE_EVENT = "shiftaware:cache-invalidate";

export function invalidateCache(...keys: string[]) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(CACHE_INVALIDATE_EVENT, { detail: { keys } }),
  );
}
