process.env.TZ = "UTC";

import { describe, it, expect } from "vitest";
import { formatDay, formatTime, formatRange } from "@/lib/utils/date-format";

describe("date-format (en-GB, 24h)", () => {
  it("formats the day", () => {
    expect(formatDay("2026-06-21T07:45:00Z")).toBe("Sun 21 Jun");
  });

  it("formats the time", () => {
    expect(formatTime("2026-06-21T07:45:00Z")).toBe("07:45");
  });

  it("formats a range with the end time only", () => {
    expect(
      formatRange("2026-06-21T07:45:00Z", "2026-06-21T13:45:00Z"),
    ).toBe("Sun 21 Jun 07:45–13:45");
  });

  it("accepts Date objects", () => {
    expect(formatDay(new Date("2026-06-21T07:45:00Z"))).toBe("Sun 21 Jun");
  });
});
