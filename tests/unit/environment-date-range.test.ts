process.env.TZ = "UTC";

import { describe, it, expect } from "vitest";
import { formatEnvironmentDateRange } from "@/lib/contexts/EnvironmentContext";

describe("formatEnvironmentDateRange", () => {
  it("collapses the month when start and end share it", () => {
    expect(
      formatEnvironmentDateRange("2026-06-26T10:00:00Z", "2026-06-29T10:00:00Z"),
    ).toBe("26-29 Jun");
  });

  it("shows both months when the range crosses a month", () => {
    expect(
      formatEnvironmentDateRange("2026-06-26T10:00:00Z", "2026-07-03T10:00:00Z"),
    ).toBe("26 Jun - 3 Jul");
  });
});
