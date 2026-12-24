process.env.TZ = "UTC";

import { describe, it, expect } from "vitest";
import {
  formatDate,
  formatDay,
  formatDayMonth,
  formatLongDay,
  formatNumericDate,
  formatTime,
  formatRange,
  formatRangeWithYear,
  formatTimestamp,
  formatTimestampSeconds,
} from "@/lib/utils/date-format";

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

  it("formats a date range with the year on each side", () => {
    expect(
      formatRangeWithYear("2026-06-26T10:00:00Z", "2026-06-29T10:00:00Z"),
    ).toBe("26 Jun 2026 – 29 Jun 2026");
  });

  it("keeps the year when the range crosses a year boundary", () => {
    expect(
      formatRangeWithYear("2026-12-30T10:00:00Z", "2027-01-02T10:00:00Z"),
    ).toBe("30 Dec 2026 – 2 Jan 2027");
  });

  it("formats full dates day-first in European style", () => {
    expect(formatDate("2026-06-21T07:45:00Z")).toBe("21 Jun 2026");
    expect(formatNumericDate("2026-06-21T07:45:00Z")).toBe("21.06.2026");
    expect(formatDayMonth("2026-06-21T07:45:00Z")).toBe("21 Jun");
    expect(formatLongDay("2026-06-21T07:45:00Z")).toBe("Sunday, 21 Jun");
  });

  it("formats timestamps day-first with a 24-hour time", () => {
    expect(formatTimestamp("2026-06-21T07:45:09Z")).toBe("21.06.2026 07:45");
    expect(formatTimestampSeconds("2026-06-21T07:45:09Z")).toBe("21.06.2026 07:45:09");
  });
});
