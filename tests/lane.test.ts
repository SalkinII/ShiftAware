import { describe, it, expect } from "vitest";
import {
  deriveLanesFromTemplates,
  UNASSIGNED_LANE_ID,
} from "../lib/types/lane";

describe("deriveLanesFromTemplates", () => {
  it("returns empty when no templates", () => {
    expect(deriveLanesFromTemplates([])).toEqual([]);
  });

  it("creates one lane per template with palette colors", () => {
    const templates = [
      { id: "t1", name: "Mobile North" },
      { id: "t2", name: "Stationary" },
    ];
    const lanes = deriveLanesFromTemplates(templates);
    expect(lanes).toHaveLength(3); // 2 templates + Unassigned
    expect(lanes[0].id).toBe("t1");
    expect(lanes[0].templateId).toBe("t1");
    expect(lanes[0].label).toBe("Mobile North");
    expect(lanes[1].id).toBe("t2");
    expect(lanes[2].id).toBe(UNASSIGNED_LANE_ID);
    expect(lanes[2].templateId).toBeNull();
  });

  it("prefers template.color over palette when set", () => {
    const templates = [
      { id: "t1", name: "Mobile North", color: "#ff0000" },
      { id: "t2", name: "Stationary", color: null },
    ];
    const lanes = deriveLanesFromTemplates(templates);
    expect(lanes[0].color).toBe("#ff0000"); // DB colour
    expect(lanes[1].color).not.toBe("#ff0000"); // Falls back to palette
  });

  it("sorts lanes by laneOrder when provided", () => {
    const templates = [
      { id: "t1", name: "Lane B", laneOrder: 2 },
      { id: "t2", name: "Lane A", laneOrder: 0 },
      { id: "t3", name: "Lane C", laneOrder: 1 },
    ];
    const lanes = deriveLanesFromTemplates(templates);
    // Excludes Unassigned lane (always last)
    expect(lanes[0].label).toBe("Lane A");
    expect(lanes[0].order).toBe(0);
    expect(lanes[1].label).toBe("Lane C");
    expect(lanes[1].order).toBe(1);
    expect(lanes[2].label).toBe("Lane B");
    expect(lanes[2].order).toBe(2);
  });
});
