import { describe, it, expect } from "vitest";
import { eventConfigSchema } from "@/lib/validations/event-config";

describe("eventConfigSchema min/max shifts", () => {
  it("rejects min greater than max", () => {
    const r = eventConfigSchema.safeParse({
      minShiftsPerPerson: 6,
      balanceThresholds: { maxShiftsPerPerson: 5 },
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0].path).toEqual(["minShiftsPerPerson"]);
      expect(r.error.issues[0].message).toBe("Min shifts cannot exceed max shifts");
    }
  });

  it("accepts min 0 with no max", () => {
    const r = eventConfigSchema.safeParse({ minShiftsPerPerson: 0 });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.minShiftsPerPerson).toBe(0);
  });

  it("accepts min equal to max", () => {
    expect(
      eventConfigSchema.safeParse({ minShiftsPerPerson: 5, balanceThresholds: { maxShiftsPerPerson: 5 } }).success,
    ).toBe(true);
  });
});
