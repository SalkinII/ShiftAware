// Pure builder for the distribution PDF: no jsPDF, no app imports.
import { canAssign } from "@/lib/algorithm/can-assign";
import { seedCrossEventConflicts } from "@/lib/algorithm/cross-event-conflicts";
import type { AllocationRule, AssignmentState, ShiftWithRelations } from "@/lib/algorithm/types";
import type { AllocationPreview } from "@/lib/domain/allocation";
import { getShiftLabel } from "@/lib/domain/shift-label";
import type { ShiftLimits } from "@/lib/domain/shift-limits";
import { formatDay, formatRange } from "@/lib/utils/date-format";

export type DistributionReportShift = ShiftWithRelations & {
  template?: { id?: string; name: string } | null;
};

/** The part of the heatmap data the report reads. The heatmap component's data conforms to it. */
export interface DistributionReportData {
  shifts: DistributionReportShift[];
  members: { id: string; alias: string; attributes?: Record<string, unknown> }[];
  assignments: { teamMemberId: string; shiftId: string }[];
  allocationRules?: AllocationRule[];
  crossEventAssignments?: {
    memberId: string;
    shift: { id: string; environmentId: string; startTime: string; endTime: string };
  }[];
  attributeDefinitions?: { name: string; type: string }[];
}

export interface DistributionReportInput {
  mode: "preview" | "final";
  tradeName: string;
  heatmap: DistributionReportData;
  preview: AllocationPreview | null;
  limits: ShiftLimits;
  now: Date;
}

export interface DistributionReport {
  mode: "preview" | "final";
  tradeName: string;
  generatedAt: Date;
  seed: number | null;
  summary: {
    filled: number;
    capacity: number;
    openSlots: number;
    violationsByKind: Record<string, number>;
  };
  days: {
    day: string;
    shifts: {
      label: string;
      time: string;
      members: string[];
      filled: number;
      capacity: number;
      eligibleUnassigned: string[];
      blockedByReason: Record<string, number>;
    }[];
  }[];
  members: {
    alias: string;
    assigned: number;
    minShifts: number;
    maxShifts: number | null;
    violations: string[];
  }[];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildDistributionReport(input: DistributionReportInput): DistributionReport {
  const { mode, tradeName, heatmap, preview, limits, now } = input;
  if (mode === "preview" && !preview) {
    throw new Error("A preview report needs a preview");
  }
  const activePreview = mode === "preview" ? preview : null;

  const shifts = heatmap.shifts
    .filter((s) => s.capacity > 0)
    .sort(
      (a, b) =>
        new Date(a.startTime).getTime() - new Date(b.startTime).getTime() || byText(a.id, b.id),
    );
  const shiftIds = new Set(shifts.map((s) => s.id));
  const memberById = new Map(heatmap.members.map((m) => [m.id, m]));

  // The state to report: the current assignments, or the proposal. A scoped preview keeps the
  // bookings of members outside its scope.
  let pairs: { teamMemberId: string; shiftId: string }[] = heatmap.assignments;
  if (activePreview) {
    const scope = activePreview.scope ? new Set(activePreview.scope.memberIds) : null;
    pairs = [
      ...heatmap.assignments.filter((a) => scope !== null && !scope.has(a.teamMemberId)),
      ...activePreview.assignments,
    ];
  }
  const seen = new Set<string>();
  pairs = pairs.filter((a) => {
    const key = `${a.teamMemberId}:${a.shiftId}`;
    if (seen.has(key) || !shiftIds.has(a.shiftId)) return false;
    seen.add(key);
    return true;
  });

  const memberShifts = new Map<string, string[]>();
  const shiftMembers = new Map<string, string[]>();
  for (const a of pairs) {
    memberShifts.set(a.teamMemberId, [...(memberShifts.get(a.teamMemberId) ?? []), a.shiftId]);
    shiftMembers.set(a.shiftId, [...(shiftMembers.get(a.shiftId) ?? []), a.teamMemberId]);
  }

  const allShiftsMap = new Map<string, ShiftWithRelations>(heatmap.shifts.map((s) => [s.id, s]));
  const crossEventShifts = new Map<string, string[]>();
  seedCrossEventConflicts(
    crossEventShifts,
    allShiftsMap,
    (heatmap.crossEventAssignments ?? []).map(({ memberId, shift }) => ({
      memberId,
      shift: {
        ...shift,
        preferences: [],
        assignments: [],
        requiredRoles: [],
        environment: { id: shift.environmentId, startDate: shift.startTime, endDate: shift.endTime },
      } as unknown as ShiftWithRelations,
    })),
  );
  const state: AssignmentState = {
    assignments: new Map(),
    memberShifts,
    crossEventShifts,
    shiftCoverage: new Map(shifts.map((s) => [s.id, (shiftMembers.get(s.id) ?? []).length])),
    reservedSlots: new Map(),
  };
  const canAssignConfig = {
    maxShiftsPerPerson: limits.maxShifts ?? Infinity,
    minRestMs: limits.minRestHours * 3600000,
  };
  const timeConstraintAttrNames = (heatmap.attributeDefinitions ?? [])
    .filter((d) => d.type === "TIME_CONSTRAINT")
    .map((d) => d.name);
  const alias = (id: string) => memberById.get(id)?.alias ?? activePreview?.memberAliases[id] ?? id;

  let filled = 0;
  let capacity = 0;
  let openSlots = 0;
  const days: DistributionReport["days"] = [];
  for (const shift of shifts) {
    const start = new Date(shift.startTime);
    const end = new Date(shift.endTime);
    const day = formatDay(start);
    const assigned = shiftMembers.get(shift.id) ?? [];
    filled += assigned.length;
    capacity += shift.capacity;
    const open = Math.max(0, shift.capacity - assigned.length);
    openSlots += open;

    const eligibleUnassigned: string[] = [];
    const blockedByReason: Record<string, number> = {};
    if (open > 0) {
      const assignedSet = new Set(assigned);
      for (const member of heatmap.members) {
        if (assignedSet.has(member.id)) continue;
        const result = canAssign(
          member.id,
          shift,
          state,
          canAssignConfig,
          heatmap.allocationRules ?? [],
          allShiftsMap,
          new Map(Object.entries(member.attributes ?? {})) as Map<string, string>,
          timeConstraintAttrNames,
        );
        if (result.eligible) eligibleUnassigned.push(member.alias);
        else if (result.reason) {
          blockedByReason[result.reason] = (blockedByReason[result.reason] ?? 0) + 1;
        }
      }
      eligibleUnassigned.sort(byText);
    }

    let group = days[days.length - 1];
    if (!group || group.day !== day) {
      group = { day, shifts: [] };
      days.push(group);
    }
    group.shifts.push({
      label: getShiftLabel(shift),
      time: formatRange(start, end).slice(day.length + 1),
      members: assigned.map(alias).sort(byText),
      filled: assigned.length,
      capacity: shift.capacity,
      eligibleUnassigned,
      blockedByReason,
    });
  }

  const violationsByKind: Record<string, number> = {};
  const count = (kind: string) => {
    violationsByKind[kind] = (violationsByKind[kind] ?? 0) + 1;
  };
  const members = heatmap.members
    .map((m) => {
      const assignedCount = (memberShifts.get(m.id) ?? []).length;
      const violations: string[] = [];
      if (assignedCount < limits.minShifts) {
        violations.push(`Below minimum (${assignedCount}/${limits.minShifts})`);
        count("min_shifts");
      }
      if (limits.maxShifts !== null && assignedCount > limits.maxShifts) {
        violations.push(`Exceeds maximum (${assignedCount}/${limits.maxShifts})`);
        count("max_shifts");
      }
      for (const v of activePreview?.violations ?? []) {
        if (v.memberId !== m.id || v.kind === "min_shifts" || v.kind === "max_shifts") continue;
        violations.push(v.detail);
        count(v.kind);
      }
      return {
        alias: m.alias,
        assigned: assignedCount,
        minShifts: limits.minShifts,
        maxShifts: limits.maxShifts,
        violations,
      };
    })
    .sort((a, b) => byText(a.alias, b.alias));
  // Violations that name no member (for example a balance rule) count in the summary only
  for (const v of activePreview?.violations ?? []) {
    if (!v.memberId) count(v.kind);
  }

  return {
    mode,
    tradeName,
    generatedAt: now,
    seed: activePreview ? activePreview.seed : null,
    summary: { filled, capacity, openSlots, violationsByKind },
    days,
    members,
  };
}
