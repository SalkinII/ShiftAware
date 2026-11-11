import type { Prisma } from "@prisma/client";

// Every write to a trade's bookings, and every change of its status, serialises on the trade's
// Environment row. The allocation commit runs at Serializable, but Postgres tracks conflicts only
// between serializable transactions, so a booking written at Read Committed during a run would go
// unseen. Lock order is Environment rows (sorted by id), then TeamMember rows.

/**
 * The commit and the status transition take this lock as their first statement.
 */
export async function lockEnvironmentRow(tx: Prisma.TransactionClient, environmentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Environment" WHERE id = ${environmentId} FOR UPDATE`;
}

/**
 * A booking writer takes this lock before it reads or writes the trade's bookings.
 *
 * It takes the row lock with a no-op UPDATE, not SELECT ... FOR UPDATE. A serializable commit
 * freezes its snapshot when its first statement starts, which is before it waits for the lock.
 * If the writer only locked the row, a commit that waited for it would then read a snapshot that
 * misses the writer's bookings. Because the writer updated the row, Postgres instead refuses the
 * waiting commit with a serialization failure, which the commit reports as a stale preview.
 */
export async function lockEnvironmentForBookingWrite(
  tx: Prisma.TransactionClient,
  environmentId: string,
): Promise<void> {
  await tx.$queryRaw`UPDATE "Environment" SET "updatedAt" = "updatedAt" WHERE id = ${environmentId} RETURNING id`;
}

/** Locks several trades in a fixed order, so two writers never wait on each other in a cycle. */
export async function lockEnvironmentsForBookingWrite(
  tx: Prisma.TransactionClient,
  environmentIds: Iterable<string>,
): Promise<void> {
  const sorted = [...new Set(environmentIds)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const id of sorted) await lockEnvironmentForBookingWrite(tx, id);
}
