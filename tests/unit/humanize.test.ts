import { describe, it, expect } from "vitest";
import { humanize } from "@/lib/utils/humanize";

describe("humanize", () => {
  it("turns snake, kebab and camel keys into labels", () => {
    expect(humanize("can_drive")).toBe("Can Drive");
    expect(humanize("shirt-size")).toBe("Shirt Size");
    expect(humanize("startTime")).toBe("Start Time");
  });

  it("returns an empty string for missing keys instead of throwing", () => {
    expect(humanize(undefined)).toBe("");
    expect(humanize(null)).toBe("");
  });
});
