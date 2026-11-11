import { expect, type Mock } from "vitest";

// A tagged $queryRaw call reaches the mock as (strings, ...values)
function sqlOf(call: unknown[]): string {
  return (call[0] as readonly string[]).join("?");
}

export type LockKind = "row" | "booking";

const PATTERNS: Record<LockKind, RegExp> = {
  // The commit and the status transition
  row: /^SELECT id FROM "Environment" WHERE id = \? FOR UPDATE$/,
  // A booking writer
  booking: /^UPDATE "Environment" SET "updatedAt" = "updatedAt" WHERE id = \? RETURNING id$/,
};

/** The environment ids locked through this $queryRaw mock, in order. */
export function lockedEnvironments(queryRaw: Mock, kind: LockKind): string[] {
  return queryRaw.mock.calls.filter((c) => PATTERNS[kind].test(sqlOf(c))).map((c) => c[1] as string);
}

/**
 * Asserts the trade's lock was issued, and issued before every call of the given mocks.
 * Fails if the lock is removed or moved after one of them.
 */
export function expectLockedBefore(
  queryRaw: Mock,
  kind: LockKind,
  environmentId: string,
  laterCalls: Mock[],
): void {
  const index = queryRaw.mock.calls.findIndex(
    (c) => PATTERNS[kind].test(sqlOf(c)) && c[1] === environmentId,
  );
  expect(index, `no ${kind} lock on Environment ${environmentId}`).toBeGreaterThanOrEqual(0);
  const lockOrder = queryRaw.mock.invocationCallOrder[index];
  let checked = 0;
  for (const later of laterCalls) {
    for (const order of later.mock.invocationCallOrder) {
      expect(lockOrder).toBeLessThan(order);
      checked++;
    }
  }
  expect(checked, "none of the later calls ran").toBeGreaterThan(0);
}
