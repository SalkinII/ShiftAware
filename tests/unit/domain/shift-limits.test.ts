import { describe, it, expect } from "vitest";
import { resolveShiftLimits } from "@/lib/domain/shift-limits";

describe("resolveShiftLimits", () => {
  it("returns defaults for a missing config", () => {
    expect(resolveShiftLimits(null)).toEqual({ minShifts: 2, maxShifts: null, minRestHours: 8 });
    expect(resolveShiftLimits(undefined)).toEqual({ minShifts: 2, maxShifts: null, minRestHours: 8 });
  });

  it("keeps a minimum of 0 and reads thresholds", () => {
    expect(
      resolveShiftLimits({
        minShiftsPerPerson: 0,
        balanceThresholds: { maxShiftsPerPerson: 5, minRestHours: 10 },
      }),
    ).toEqual({ minShifts: 0, maxShifts: 5, minRestHours: 10 });
  });

  it("treats a missing max as unlimited and tolerates non-object thresholds", () => {
    expect(resolveShiftLimits({ minShiftsPerPerson: 3, balanceThresholds: {} }).maxShifts).toBeNull();
    expect(resolveShiftLimits({ minShiftsPerPerson: 3, balanceThresholds: "x" }).maxShifts).toBeNull();
  });
});
