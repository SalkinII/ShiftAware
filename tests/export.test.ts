process.env.TZ = "UTC";

import { describe, it, expect, vi, beforeEach } from "vitest";
import { exportDistributionReport } from "../lib/utils/export";
import type { DistributionReport } from "../lib/domain/distribution-report";

const textMock = vi.fn();
const setFontSizeMock = vi.fn();
const setTextColorMock = vi.fn();
const addPageMock = vi.fn();
const saveMock = vi.fn();
const setPageMock = vi.fn();
let lastInstanceOpts: any = {};
let pageCount = 1;

const autoTableMock = vi.fn();

vi.mock("jspdf", () => {
  return {
    default: class JsPDFMock {
      internal = {
        getNumberOfPages: () => pageCount,
        pageSize: {
          getWidth: () => 210,
          getHeight: () => 297,
        },
      };
      constructor(opts?: any) {
        lastInstanceOpts = opts;
      }
      text = textMock;
      setFontSize = setFontSizeMock;
      setTextColor = setTextColorMock;
      addPage = addPageMock;
      save = saveMock;
      setPage = setPageMock;
    },
  };
});

vi.mock("jspdf-autotable", () => ({
  default: (...args: any[]) => autoTableMock(...args),
}));

beforeEach(() => {
  textMock.mockClear();
  setFontSizeMock.mockClear();
  setTextColorMock.mockClear();
  addPageMock.mockClear();
  saveMock.mockClear();
  autoTableMock.mockClear();
  setPageMock.mockClear();
  lastInstanceOpts = {};
  pageCount = 1;
});

const sampleReport: DistributionReport = {
  mode: "preview",
  tradeName: "Starlight",
  generatedAt: new Date("2026-06-26T10:00:00Z"),
  seed: 42,
  summary: { filled: 1, capacity: 2, openSlots: 1, violationsByKind: { min_shifts: 1 } },
  days: [
    {
      day: "Fri 26 Jun",
      shifts: [
        {
          label: "Mobile Night",
          time: "10:00–12:00",
          members: ["Alpha"],
          filled: 1,
          capacity: 2,
          eligibleUnassigned: ["Charlie"],
          blockedByReason: { time_conflict: 1 },
        },
      ],
    },
  ],
  members: [
    { alias: "Alpha", assigned: 2, minShifts: 1, maxShifts: null, violations: [] },
    { alias: "Bravo", assigned: 1, minShifts: 2, maxShifts: 5, violations: ["Below minimum (1/2)"] },
  ],
};

describe("exportDistributionReport", () => {
  it("writes the preview header with the seed", () => {
    exportDistributionReport(sampleReport);
    const texts = textMock.mock.calls.map(([t]) => t as string);
    expect(texts.some((t) => t.includes("PREVIEW, not committed") && t.includes("Seed: 42"))).toBe(true);
  });

  it("writes the final header without a seed", () => {
    exportDistributionReport({ ...sampleReport, mode: "final", seed: null });
    const texts = textMock.mock.calls.map(([t]) => t as string);
    expect(texts).toContain("Final distribution");
    expect(texts.some((t) => t.includes("Seed"))).toBe(false);
  });

  it("builds one table per day plus the members table", () => {
    exportDistributionReport(sampleReport);
    expect(autoTableMock).toHaveBeenCalledTimes(2);
    const [, dayCfg] = autoTableMock.mock.calls[0];
    expect(dayCfg.head[0]).toEqual(["Shift", "Time", "Members", "Filled", "Open: eligible / blocked"]);
    expect(dayCfg.body[0].slice(0, 4)).toEqual(["Mobile Night", "10:00–12:00", "Alpha", "1/2"]);
    expect(dayCfg.body[0][4]).toBe("1 eligible (Charlie) / 1 blocked (1 overlapping shift)");
    expect(JSON.stringify(autoTableMock.mock.calls.map(([, c]) => c.body))).not.toMatch(/[a-z]+_[a-z]+/);
  });

  it("prints readable violation kinds and the shared timestamp format", () => {
    exportDistributionReport(sampleReport);
    const texts = textMock.mock.calls.map(([t]) => t as string);
    const summary = texts.find((t) => t.startsWith("Filled:"))!;
    expect(summary).toContain("(1 below minimum)");
    expect(summary).not.toMatch(/[a-z]+_[a-z]+/);
    expect(texts).toContain("Generated on: 26.06.2026 10:00");
  });

  it("prints the bare count in Assigned, the limits in Min and Max, and none for a null max", () => {
    exportDistributionReport(sampleReport);
    const [, membersCfg] = autoTableMock.mock.calls[1];
    expect(membersCfg.head[0]).toEqual(["Member", "Assigned", "Min", "Max", "Violations"]);
    expect(membersCfg.body[0].slice(1, 4)).toEqual([2, 1, "none"]);
    expect(membersCfg.body[1].slice(1, 4)).toEqual([1, 2, 5]);
    expect(membersCfg.body[1][4]).toBe("Below minimum (1/2)");
  });

  it("saves a filename derived from the trade name and mode", () => {
    exportDistributionReport(sampleReport);
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock.mock.calls[0][0]).toBe("Starlight_Distribution_Preview_26.06.2026.pdf");
  });
});
