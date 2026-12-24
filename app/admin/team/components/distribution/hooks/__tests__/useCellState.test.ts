import { describe, it, expect } from "vitest";
import { deriveCellState, derivePreviewCellState } from "../useCellState";
import type { AssignmentState, ShiftWithRelations } from "@/lib/algorithm/types";

function makeState(overrides: Partial<AssignmentState> = {}): AssignmentState {
  return {
    assignments: new Map(),
    memberShifts: new Map(),
    shiftCoverage: new Map(),
    reservedSlots: new Map(),
    ...overrides,
  };
}

const shift = {
  id: "shift-1",
  templateId: "tmpl-1",
  capacity: 3,
  startTime: new Date("2026-08-01T08:00:00Z"),
  endTime: new Date("2026-08-01T16:00:00Z"),
  requiredRoles: [],
  preferences: [],
  assignments: [],
  environment: { id: "evt-1", startDate: new Date("2026-08-01"), endDate: new Date("2026-08-03") },
} as unknown as ShiftWithRelations;

const config = { maxShiftsPerPerson: 3, minRestMs: 0 };
const allShiftsMap = new Map([[shift.id, shift]]);

describe("deriveCellState", () => {
  it("returns eligible with no reason when unconstrained", () => {
    const state = makeState();
    state.memberShifts.set("m1", []);
    state.shiftCoverage.set(shift.id, 0);

    const result = deriveCellState(
      "m1",
      shift,
      false,
      false,
      state,
      config,
      [],
      allShiftsMap,
      new Map(),
      [],
    );

    expect(result).toEqual({ state: "eligible" });
  });

  it("returns blocked with the canAssign reason when at max shifts", () => {
    const state = makeState();
    state.memberShifts.set("m1", ["s1", "s2", "s3"]);
    state.shiftCoverage.set(shift.id, 0);

    const result = deriveCellState(
      "m1",
      shift,
      false,
      false,
      state,
      config,
      [],
      allShiftsMap,
      new Map(),
      [],
    );

    expect(result).toEqual({ state: "blocked", reason: "max_shifts" });
  });

  it("returns conflict with the reason when assigned but no longer eligible", () => {
    const state = makeState();
    state.memberShifts.set("m1", ["s1", "s2", "s3", shift.id]);
    state.shiftCoverage.set(shift.id, 1);

    const result = deriveCellState(
      "m1",
      shift,
      true,
      false,
      state,
      config,
      [],
      allShiftsMap,
      new Map(),
      [],
    );

    expect(result).toEqual({ state: "conflict", reason: "max_shifts" });
  });
});

describe("deriveCellState for a booked cell", () => {
  const booked = (state: AssignmentState, map = allShiftsMap) =>
    deriveCellState("m1", shift, true, false, state, config, [], map, new Map(), []);

  it("is assigned when nothing else overlaps", () => {
    const state = makeState();
    state.memberShifts.set("m1", [shift.id]);
    state.shiftCoverage.set(shift.id, 1);
    expect(booked(state)).toEqual({ state: "assigned" });
  });

  it("is assigned when the shift is exactly at capacity", () => {
    const state = makeState();
    state.memberShifts.set("m1", [shift.id]);
    state.shiftCoverage.set(shift.id, 3);
    expect(booked(state)).toEqual({ state: "assigned" });
  });

  it("is conflict when the shift is over capacity", () => {
    const state = makeState();
    state.memberShifts.set("m1", [shift.id]);
    state.shiftCoverage.set(shift.id, 4);
    expect(booked(state)).toEqual({ state: "conflict", reason: "capacity" });
  });

  it("is conflict when it overlaps a different booking", () => {
    const other = {
      ...shift,
      id: "shift-2",
      startTime: new Date("2026-08-01T12:00:00Z"),
      endTime: new Date("2026-08-01T20:00:00Z"),
    } as unknown as ShiftWithRelations;
    const map = new Map([
      [shift.id, shift],
      [other.id, other],
    ]);
    const state = makeState();
    state.memberShifts.set("m1", [shift.id, other.id]);
    state.shiftCoverage.set(shift.id, 1);
    expect(booked(state, map)).toEqual({
      state: "conflict",
      reason: "time_conflict",
    });
  });
});

describe("derivePreviewCellState", () => {
  it("returns proposed for a pair only the preview has", () => {
    expect(derivePreviewCellState(false, true, true)).toBe("proposed");
  });
  it("returns dropped for a booked pair the preview omits", () => {
    expect(derivePreviewCellState(true, false, true)).toBe("dropped");
  });
  it("returns kept for a pair in both", () => {
    expect(derivePreviewCellState(true, true, true)).toBe("kept");
  });
  it("returns null outside the scope", () => {
    expect(derivePreviewCellState(true, false, false)).toBeNull();
    expect(derivePreviewCellState(false, true, false)).toBeNull();
  });
  it("returns null when neither booked nor proposed", () => {
    expect(derivePreviewCellState(false, false, true)).toBeNull();
  });
});
