import { describe, it, expect } from "vitest";
import { getShiftLabel } from "@/lib/domain/shift-label";

describe("getShiftLabel", () => {
  it("returns the template name", () => {
    expect(getShiftLabel({ template: { name: "Mobile Night" } })).toBe(
      "Mobile Night",
    );
  });

  it("returns Unassigned when the shift has no template", () => {
    expect(getShiftLabel({ template: null })).toBe("Unassigned");
    expect(getShiftLabel({})).toBe("Unassigned");
  });
});
