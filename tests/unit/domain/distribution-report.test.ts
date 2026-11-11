process.env.TZ = "UTC";

import { describe, it, expect } from "vitest";
import {
  buildDistributionReport,
  type DistributionReportData,
} from "@/lib/domain/distribution-report";
import type { AllocationPreview } from "@/lib/domain/allocation";

const limits = { minShifts: 1, maxShifts: null, minRestHours: 8 };
const now = new Date("2026-06-26T09:00:00Z");

function shift(id: string, start: string, end: string, capacity: number, name: string) {
  return {
    id,
    environmentId: "env-1",
    templateId: "tpl",
    template: { id: "tpl", name },
    startTime: start,
    endTime: end,
    capacity,
    preferences: [],
    assignments: [],
    requiredRoles: [],
  } as unknown as DistributionReportData["shifts"][number];
}

// s1 (capacity 1) is full with A. s2 overlaps s1 and has one open slot (B holds the other).
// A is blocked from s2 by time, C is eligible. s3 is a capacity-0 marker.
const heatmap: DistributionReportData = {
  shifts: [
    shift("s1", "2026-06-26T08:00:00Z", "2026-06-26T12:00:00Z", 1, "Morning"),
    shift("s2", "2026-06-26T10:00:00Z", "2026-06-26T14:00:00Z", 2, "Night"),
    shift("s3", "2026-06-27T10:00:00Z", "2026-06-27T14:00:00Z", 0, "Marker"),
  ],
  members: [
    { id: "a", alias: "A" },
    { id: "b", alias: "B" },
    { id: "c", alias: "C" },
  ],
  assignments: [
    { teamMemberId: "a", shiftId: "s1" },
    { teamMemberId: "b", shiftId: "s2" },
  ],
};

describe("buildDistributionReport", () => {
  it("summarises a final distribution and classifies the open shift", () => {
    const report = buildDistributionReport({
      mode: "final",
      tradeName: "Starlight",
      heatmap,
      preview: null,
      limits: { ...limits, maxShifts: 5 },
      now,
    });
    expect(report.seed).toBeNull();
    expect(report.mode).toBe("final");
    expect(report.generatedAt).toBe(now);
    expect(report.summary).toMatchObject({ filled: 2, capacity: 3, openSlots: 1 });
    expect(report.days.map((d) => d.day)).toEqual(["Fri 26 Jun"]);
    const open = report.days[0].shifts.find((s) => s.label === "Night")!;
    expect(open.time).toBe("10:00–14:00");
    expect(open.members).toEqual(["B"]);
    expect(open.eligibleUnassigned).toEqual(["C"]);
    expect(open.blockedByReason).toEqual({ time_conflict: 1 });
    const full = report.days[0].shifts.find((s) => s.label === "Morning")!;
    expect(full.eligibleUnassigned).toEqual([]);
    expect(full.blockedByReason).toEqual({});
  });

  it("blocks a member who is at the maximum", () => {
    const report = buildDistributionReport({
      mode: "final",
      tradeName: "T",
      heatmap,
      preview: null,
      limits: { ...limits, maxShifts: 1 },
      now,
    });
    const open = report.days[0].shifts.find((s) => s.label === "Night")!;
    expect(open.eligibleUnassigned).toEqual(["C"]);
    expect(open.blockedByReason).toEqual({ max_shifts: 1 });
  });

  it("does not list capacity-0 shifts", () => {
    const report = buildDistributionReport({
      mode: "final",
      tradeName: "T",
      heatmap,
      preview: null,
      limits,
      now,
    });
    expect(report.days.flatMap((d) => d.shifts).map((s) => s.label)).toEqual(["Morning", "Night"]);
  });

  it("uses the proposal in preview mode and keeps the seed", () => {
    const preview: AllocationPreview = {
      dryRun: true,
      scope: null,
      seed: 7,
      inputHash: "h",
      assignments: [
        { shiftId: "s1", teamMemberId: "c", role: "TEAM_MEMBER" },
        { shiftId: "s2", teamMemberId: "a", role: "TEAM_MEMBER" },
      ],
      violations: [],
      ruleMatchSummaries: [],
      memberAliases: {},
      shiftCoverage: {},
    };
    const report = buildDistributionReport({
      mode: "preview",
      tradeName: "T",
      heatmap,
      preview,
      limits,
      now,
    });
    expect(report.mode).toBe("preview");
    expect(report.seed).toBe(7);
    const shifts = report.days.flatMap((d) => d.shifts);
    expect(shifts.find((s) => s.label === "Morning")!.members).toEqual(["C"]);
    expect(shifts.find((s) => s.label === "Night")!.members).toEqual(["A"]);
    expect(report.members.map((m) => [m.alias, m.assigned])).toEqual([
      ["A", 1],
      ["B", 0],
      ["C", 1],
    ]);
    expect(report.summary.violationsByKind).toEqual({ min_shifts: 1 });
  });

  it("keeps the bookings of members outside a preview scope", () => {
    const preview: AllocationPreview = {
      dryRun: true,
      scope: { memberIds: ["c"] },
      seed: 1,
      inputHash: "h",
      assignments: [{ shiftId: "s2", teamMemberId: "c", role: "TEAM_MEMBER" }],
      violations: [],
      ruleMatchSummaries: [],
      memberAliases: {},
      shiftCoverage: {},
    };
    const report = buildDistributionReport({
      mode: "preview",
      tradeName: "T",
      heatmap,
      preview,
      limits,
      now,
    });
    const shifts = report.days.flatMap((d) => d.shifts);
    expect(shifts.find((s) => s.label === "Morning")!.members).toEqual(["A"]);
    expect(shifts.find((s) => s.label === "Night")!.members).toEqual(["B", "C"]);
  });

  it("carries a null maximum into the member rows", () => {
    const report = buildDistributionReport({
      mode: "final",
      tradeName: "T",
      heatmap,
      preview: null,
      limits,
      now,
    });
    expect(report.members[0]).toMatchObject({ alias: "A", minShifts: 1, maxShifts: null });
  });

  it("throws for a preview report without a preview", () => {
    expect(() =>
      buildDistributionReport({ mode: "preview", tradeName: "T", heatmap, preview: null, limits, now }),
    ).toThrow();
  });
});
