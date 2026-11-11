import { TeamMember, Shift, Assignment, ShiftPreference } from "@prisma/client";

export interface AssignmentState {
  assignments: Map<string, Assignment[]>; // shiftId -> assignments
  memberShifts: Map<string, string[]>; // memberId -> shiftIds, THIS event only — counts toward maxShiftsPerPerson
  crossEventShifts?: Map<string, string[]>; // memberId -> shiftIds from OTHER events — overlap/rest-time checks only, never counted toward maxShiftsPerPerson
  shiftCoverage: Map<string, number>; // shiftId -> current count
  reservedSlots: Map<string, number>; // shiftId → slots reserved for BALANCE
}

export interface AssignmentScore {
  preferenceMatch: number;
  workloadFairness: number;
  overall: number;
}

export interface AlgorithmWeights {
  preferenceMatch: number;
  workloadFairness: number;
}

export interface AlgorithmResult {
  assignments: Assignment[];
  scores: Map<string, AssignmentScore>; // assignmentId -> score
  violations: Violation[];
  explanations: Map<string, string>; // assignmentId -> explanation
  ruleMatchSummaries?: string[]; // per-shift rule filter exclusion reasons
}

export interface ConstraintViolation {
  type: string;
  message: string;
  severity: "hard" | "soft";
  conflictingShiftId?: string;
}

export interface AllocationRule {
  id: string;
  ruleKind?: "FILTER" | "BALANCE"; // defaults to "FILTER" for backward compat
  shiftType: string; // shift template ID (legacy field name)
  attribute: string;
  operator: "EQUALS" | "NOT_EQUALS" | "CONTAINS" | "ONE_OF";
  value: string;
  balanceMode?: "REQUIRE_ONE" | "REQUIRE_RATIO";
  minRatio?: number;
  maxRatio?: number;
}

export type TeamMemberWithRelations = TeamMember & {
  preferences: (ShiftPreference & { shift: Shift })[];
  assignments: (Assignment & { shift: Shift })[];
};

export type ShiftWithRelations = Shift & {
  preferences: (ShiftPreference & { teamMember: TeamMember })[];
  assignments: (Assignment & { teamMember: TeamMember })[];
  requiredRoles: { role: string; count: number }[];
  environment: { id: string; startDate: Date; endDate: Date };
};

export interface Violation {
  kind: "max_shifts" | "filter_rule" | "balance_rule" | "capacity" | "min_shifts" | "time_conflict";
  memberId?: string;
  shiftId?: string;
  detail: string;
}
