// Merged from: lib/services/event-status-guard.ts + lib/services/event-status-permissions.ts
import { prisma } from "@/lib/db";
import type { EnvironmentStatus, Prisma } from "@prisma/client";

export type GuardAction =
  | "SHIFT_MUTATE"
  | "PREFERENCE_MUTATE"
  | "ASSIGNMENT_ALGORITHM"
  | "ASSIGNMENT_MANUAL"
  | "REGISTRATION_MUTATE"
  | "EVENT_MUTATE"
  | "CONFIG_MUTATE"
  | "EVENT_DELETE";

export class StatusGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatusGuardError";
  }
}

export const PERMISSION_MAP: Record<EnvironmentStatus, Record<GuardAction, boolean>> = {
  PLANNING: {
    SHIFT_MUTATE: true, PREFERENCE_MUTATE: false, ASSIGNMENT_ALGORITHM: false,
    ASSIGNMENT_MANUAL: false, REGISTRATION_MUTATE: true, EVENT_MUTATE: true, CONFIG_MUTATE: true, EVENT_DELETE: true,
  },
  OPEN_FOR_PREFERENCES: {
    SHIFT_MUTATE: false, PREFERENCE_MUTATE: true, ASSIGNMENT_ALGORITHM: false,
    ASSIGNMENT_MANUAL: false, REGISTRATION_MUTATE: true, EVENT_MUTATE: false, CONFIG_MUTATE: true, EVENT_DELETE: false,
  },
  ASSIGNING: {
    SHIFT_MUTATE: false, PREFERENCE_MUTATE: false, ASSIGNMENT_ALGORITHM: true,
    ASSIGNMENT_MANUAL: true, REGISTRATION_MUTATE: true, EVENT_MUTATE: false, CONFIG_MUTATE: true, EVENT_DELETE: false,
  },
  FINALIZED: {
    SHIFT_MUTATE: false, PREFERENCE_MUTATE: false, ASSIGNMENT_ALGORITHM: false,
    ASSIGNMENT_MANUAL: true, REGISTRATION_MUTATE: true, EVENT_MUTATE: false, CONFIG_MUTATE: false, EVENT_DELETE: false,
  },
  COMPLETED: {
    SHIFT_MUTATE: false, PREFERENCE_MUTATE: false, ASSIGNMENT_ALGORITHM: false,
    ASSIGNMENT_MANUAL: false, REGISTRATION_MUTATE: false, EVENT_MUTATE: false, CONFIG_MUTATE: false, EVENT_DELETE: true,
  },
};

export async function assertEventStatusAllows(
  environmentId: string,
  action: GuardAction,
  client: Prisma.TransactionClient = prisma,
): Promise<void> {
  const event = await client.environment.findUnique({ where: { id: environmentId }, select: { status: true } });
  if (!event) throw new StatusGuardError("Trade not found");
  if (!PERMISSION_MAP[event.status]?.[action]) {
    throw new StatusGuardError(`Action not allowed: trade status is ${event.status}`);
  }
}

export function canMutateShifts(status: EnvironmentStatus): boolean {
  return PERMISSION_MAP[status]?.SHIFT_MUTATE === true;
}
export function canRunAlgorithm(status: EnvironmentStatus): boolean {
  return PERMISSION_MAP[status]?.ASSIGNMENT_ALGORITHM === true;
}
export function canManuallyAssign(status: EnvironmentStatus): boolean {
  return PERMISSION_MAP[status]?.ASSIGNMENT_MANUAL === true;
}
export function canMutateEvent(status: EnvironmentStatus): boolean {
  return PERMISSION_MAP[status]?.EVENT_MUTATE === true;
}
export function canShowSwapPanel(status: EnvironmentStatus): boolean {
  return status === "ASSIGNING" || status === "FINALIZED";
}
export function canDeleteEvent(status: EnvironmentStatus): boolean {
  return PERMISSION_MAP[status]?.EVENT_DELETE === true;
}
