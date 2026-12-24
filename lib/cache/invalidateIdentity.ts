import { invalidateCache } from "./invalidateCache";

/** Invalidate identity-related cache (global, not environment-scoped). */
export function invalidateIdentity() {
  invalidateCache("identity", "identity:*", "members", "members:*");
}
