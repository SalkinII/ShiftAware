import { canAssign, CanAssignConfig, CanAssignResult } from "@/lib/algorithm/can-assign";
import type { AllocationRule, ShiftWithRelations, AssignmentState } from "@/lib/algorithm/types";

export type CellState =
  | "blocked"
  | "eligible"
  | "preferred"
  | "assigned"
  | "conflict"
  | "proposed"
  | "dropped"
  | "kept";

// Compares a preview with the current assignments for one cell.
// null means the cell is outside the preview scope or unchanged and unbooked,
// so the caller falls back to deriveCellState.
export function derivePreviewCellState(
  isAssignedNow: boolean,
  isInPreview: boolean,
  inScope: boolean,
): "proposed" | "dropped" | "kept" | null {
  if (!inScope) return null;
  if (isInPreview && isAssignedNow) return "kept";
  if (isInPreview) return "proposed";
  if (isAssignedNow) return "dropped";
  return null;
}

export interface CellStateResult {
  state: CellState;
  reason?: NonNullable<CanAssignResult["reason"]>;
}

function withoutOwnBooking(
  state: AssignmentState,
  memberId: string,
  shiftId: string,
): AssignmentState {
  const memberShifts = new Map(state.memberShifts);
  memberShifts.set(
    memberId,
    (state.memberShifts.get(memberId) ?? []).filter((id) => id !== shiftId),
  );
  const shiftCoverage = new Map(state.shiftCoverage);
  shiftCoverage.set(shiftId, Math.max(0, (state.shiftCoverage.get(shiftId) ?? 0) - 1));
  return { ...state, memberShifts, shiftCoverage };
}

export function deriveCellState(
  memberId: string,
  shift: ShiftWithRelations,
  isAssigned: boolean,
  hasWantPreference: boolean,
  state: AssignmentState,
  config: CanAssignConfig,
  rules: AllocationRule[],
  allShiftsMap: Map<string, ShiftWithRelations>,
  memberAttrs: Map<string, string>,
  timeConstraintAttrNames: string[],
): CellStateResult {
  // A booked cell is judged against the member's other bookings and the shift's other
  // holders: canAssign sees a shift's own booking as an overlap and as filled capacity.
  const judged = isAssigned ? withoutOwnBooking(state, memberId, shift.id) : state;
  const { eligible, reason } = canAssign(
    memberId,
    shift,
    judged,
    config,
    rules,
    allShiftsMap,
    memberAttrs,
    timeConstraintAttrNames,
  );
  if (isAssigned) {
    return eligible ? { state: "assigned" } : { state: "conflict", reason };
  }
  if (!eligible) return { state: "blocked", reason };
  if (hasWantPreference) return { state: "preferred" };
  return { state: "eligible" };
}
