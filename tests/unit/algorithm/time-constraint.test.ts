import { describe, it, expect } from "vitest";
import { evaluateTimeConstraint, type TimeConstraintValue } from "@/lib/algorithm/time-constraint";

describe("evaluateTimeConstraint", () => {
  it("allows any shift when no availability windows are set", () => {
    const value: TimeConstraintValue = { availabilityWindows: [] };
    const result = evaluateTimeConstraint(value, new Date("2026-08-01T08:00:00Z"), new Date("2026-08-01T16:00:00Z"));
    expect(result.ok).toBe(true);
  });

  it("blocks a shift outside the single availability window", () => {
    const value: TimeConstraintValue = {
      availabilityWindows: [{ arriveAfter: "2026-08-01T12:00:00Z", leaveBefore: "2026-08-01T20:00:00Z" }],
    };
    const result = evaluateTimeConstraint(value, new Date("2026-08-01T08:00:00Z"), new Date("2026-08-01T16:00:00Z"));
    expect(result).toEqual({ ok: false, reason: "outside_availability" });
  });

  it("allows a shift fully inside the single availability window", () => {
    const value: TimeConstraintValue = {
      availabilityWindows: [{ arriveAfter: "2026-08-01T06:00:00Z", leaveBefore: "2026-08-01T20:00:00Z" }],
    };
    const result = evaluateTimeConstraint(value, new Date("2026-08-01T08:00:00Z"), new Date("2026-08-01T16:00:00Z"));
    expect(result.ok).toBe(true);
  });

  it("allows a shift that fits the second of two windows but not the first", () => {
    const value: TimeConstraintValue = {
      availabilityWindows: [
        { arriveAfter: "2026-08-01T00:00:00Z", leaveBefore: "2026-08-01T04:00:00Z" },
        { arriveAfter: "2026-08-02T12:00:00Z", leaveBefore: "2026-08-02T20:00:00Z" },
      ],
    };
    const result = evaluateTimeConstraint(value, new Date("2026-08-02T13:00:00Z"), new Date("2026-08-02T18:00:00Z"));
    expect(result.ok).toBe(true);
  });

  it("ignores legacy dailyBlackouts data", () => {
    const value = {
      availabilityWindows: [],
      dailyBlackouts: [{ date: "2026-08-01", startHour: 22, endHour: 6 }],
    } as unknown as TimeConstraintValue;
    const result = evaluateTimeConstraint(value, new Date("2026-08-01T23:00:00Z"), new Date("2026-08-02T01:00:00Z"));
    expect(result.ok).toBe(true);
  });
});
