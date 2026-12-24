import { describe, it, expect } from "vitest";
import {
  normalizeTimeConstraintInput,
  parseStoredAttributeValue,
} from "@/lib/utils/attribute-value";

describe("parseStoredAttributeValue", () => {
  it("unwraps legacy double-encoded TIME_CONSTRAINT JSON", () => {
    const inner = JSON.stringify({
      availabilityWindows: [{ arriveAfter: "2026-06-20T04:00:00.000Z", leaveBefore: "2026-06-22T00:00:00.000Z" }],
      dailyBlackouts: [{ date: "2026-12-22", startHour: 19, endHour: 6 }],
    });
    expect(parseStoredAttributeValue(JSON.stringify(inner))).toMatchObject({
      availabilityWindows: expect.any(Array),
    });
  });

  it("parses normal JSON strings and leaves plain text alone", () => {
    expect(parseStoredAttributeValue('"FINTA"')).toBe("FINTA");
    expect(parseStoredAttributeValue("plain text")).toBe("plain text");
    expect(parseStoredAttributeValue("false")).toBe(false);
  });
});

describe("normalizeTimeConstraintInput", () => {
  it("accepts an object or JSON string and removes legacy blackouts", () => {
    const expected = { availabilityWindows: [{ arriveAfter: "a", leaveBefore: "b" }] };
    expect(normalizeTimeConstraintInput(JSON.stringify(expected))).toEqual(expected);
    expect(normalizeTimeConstraintInput(expected)).toEqual(expected);
    expect(normalizeTimeConstraintInput(JSON.stringify(JSON.stringify({ ...expected, dailyBlackouts: [] })))).toEqual(expected);
  });
});
