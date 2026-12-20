import { describe, it, expect } from "vitest";
import {
  toDatetimeLocalValue,
  fromDatetimeLocalValue,
} from "@/components/features/Identity/AttributeValueField";

describe("datetime-local conversion", () => {
  it("displays a UTC ISO timestamp in local time, not sliced UTC", () => {
    // 2026-06-20T18:00:00.000Z is 20:00 in CEST (UTC+2)
    const utcIso = "2026-06-20T18:00:00.000Z";
    const local = toDatetimeLocalValue(utcIso);
    const asDate = new Date(utcIso);
    const expectedLocal = new Date(
      asDate.getTime() - asDate.getTimezoneOffset() * 60000,
    )
      .toISOString()
      .slice(0, 16);
    expect(local).toBe(expectedLocal);
  });

  it("round-trips a local datetime-local value back to the same UTC instant", () => {
    const utcIso = "2026-06-20T18:00:00.000Z";
    const local = toDatetimeLocalValue(utcIso);
    const backToUtc = fromDatetimeLocalValue(local);
    expect(backToUtc).toBe(utcIso);
  });
});
