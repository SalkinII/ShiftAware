import { createHash } from "crypto";
import type { ShiftLimits } from "@/lib/domain/shift-limits";

/**
 * Everything an allocation run reads. Two runs with the same hash and the same seed
 * produce the same assignments, so a commit can prove it reproduces its preview.
 */
export interface AllocationHashInput {
  shifts: {
    id: string;
    startTime: Date;
    endTime: Date;
    capacity: number;
    templateId: string | null;
    requiredRoles: { role: string; count: number }[];
  }[];
  memberIds: string[];
  preferences: { teamMemberId: string; shiftId: string; wantLevel: string }[];
  /** The trade's current bookings, of every member, with their roles. */
  assignments: { teamMemberId: string; shiftId: string; role: string }[];
  /** memberId -> attribute name -> value, for allocated members and outside holders */
  memberAttributes: Record<string, Record<string, unknown>>;
  crossTradeAssignments: { memberId: string; shiftId: string; startTime: Date; endTime: Date }[];
  timeConstraintAttrNames: string[];
  limits: ShiftLimits;
  algorithmWeights: unknown;
  /** Kept in stored order: the optimizer reads the rules in this order. */
  allocationRules: unknown[];
  scope: { memberIds: string[] } | null;
}

// Plain string order, independent of locale
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function byKey<T>(items: T[], key: (item: T) => string): T[] {
  return [...items].sort((a, b) => compare(key(a), key(b)));
}

// Object keys sorted, dates as ISO strings, undefined object members dropped; array order is kept
function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort(compare)) {
      const member = (value as Record<string, unknown>)[key];
      if (member !== undefined) out[key] = canonical(member);
    }
    return out;
  }
  return value;
}

/** SHA-256 hex of the canonical JSON of the allocation inputs. Row order does not change it. */
export function computeInputHash(input: AllocationHashInput): string {
  const normalized = {
    shifts: byKey(input.shifts, (s) => s.id).map((s) => ({
      id: s.id,
      startTime: s.startTime,
      endTime: s.endTime,
      capacity: s.capacity,
      templateId: s.templateId,
      requiredRoles: byKey(s.requiredRoles, (r) => r.role).map((r) => ({
        role: r.role,
        count: r.count,
      })),
    })),
    memberIds: [...input.memberIds].sort(compare),
    preferences: byKey(input.preferences, (p) => `${p.teamMemberId}\u0000${p.shiftId}`).map((p) => ({
      teamMemberId: p.teamMemberId,
      shiftId: p.shiftId,
      wantLevel: p.wantLevel,
    })),
    assignments: byKey(input.assignments, (a) => `${a.teamMemberId}\u0000${a.shiftId}`).map((a) => ({
      teamMemberId: a.teamMemberId,
      shiftId: a.shiftId,
      role: a.role,
    })),
    memberAttributes: input.memberAttributes,
    crossTradeAssignments: byKey(input.crossTradeAssignments, (a) => `${a.memberId}\u0000${a.shiftId}`).map((a) => ({
      memberId: a.memberId,
      shiftId: a.shiftId,
      startTime: a.startTime,
      endTime: a.endTime,
    })),
    timeConstraintAttrNames: [...input.timeConstraintAttrNames].sort(compare),
    limits: input.limits,
    algorithmWeights: input.algorithmWeights,
    allocationRules: input.allocationRules,
    scope: input.scope ? { memberIds: [...input.scope.memberIds].sort(compare) } : null,
  };
  return createHash("sha256").update(JSON.stringify(canonical(normalized))).digest("hex");
}
