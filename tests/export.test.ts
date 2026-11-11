process.env.TZ = "UTC";

import { describe, it, expect, vi, beforeEach } from "vitest";
import { exportScheduleToPDF, exportDistributionReport } from "../lib/utils/export";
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

const sampleShifts = [
  {
    id: "s1",
    template: { name: "Mobile Night" },
    startTime: "2026-06-26T10:00:00Z",
    endTime: "2026-06-26T12:00:00Z",
    capacity: 2,
    assignments: [
      {
        id: "a1",
        teamMemberId: "m1",
        teamMember: { id: "m1", alias: "Alpha", avatarId: "A" },
        assignmentType: "ALGORITHM",
        role: "TEAM_MEMBER",
      },
    ],
    environment: { name: "Starlight" },
  },
  {
    id: "s2",
    startTime: "2026-06-27T10:00:00Z",
    endTime: "2026-06-27T12:00:00Z",
    capacity: 1,
    assignments: [
      {
        id: "a2",
        teamMemberId: "m2",
        teamMember: { id: "m2", alias: "Bravo", avatarId: "B" },
        assignmentType: "ALGORITHM",
        role: "TEAM_MEMBER",
      },
    ],
    environment: { name: "Starlight" },
  },
];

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

describe("exportScheduleToPDF", () => {
  it("throws when no shifts are provided", () => {
    expect(() => exportScheduleToPDF([], { orientation: "portrait" })).toThrow(
      "No shifts available to export",
    );
  });

  it("respects orientation and filters to member scope", () => {
    exportScheduleToPDF(sampleShifts, {
      orientation: "portrait",
      memberId: "m1",
    });
    expect(lastInstanceOpts.orientation).toBe("portrait");

    const [, tableCfg] = autoTableMock.mock.calls[0];
    expect(tableCfg.body).toHaveLength(1);
    expect(tableCfg.body[0][2]).toContain("Mobile Night");

    const scopeLine = textMock.mock.calls.find(([text]) =>
      (text as string).startsWith("Scope: Member"),
    );
    expect(scopeLine?.[0]).toContain("Alpha");
  });

  it("adds pseudonym mapping sheet when requested", () => {
    exportScheduleToPDF(sampleShifts, { includePseudonymMap: true });
    expect(addPageMock).toHaveBeenCalledTimes(1);
    expect(autoTableMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    const [, mappingCfg] = autoTableMock.mock.calls[1];
    expect(mappingCfg.head[0]).toEqual(["Alias"]);
  });

  it("does not include the member's avatar emoji in the assignments column (jsPDF's default font can't render it)", () => {
    exportScheduleToPDF(sampleShifts);
    const [, tableCfg] = autoTableMock.mock.calls[0];
    expect(tableCfg.body[0][3]).toBe("Alpha");
    expect(tableCfg.body[1][3]).toBe("Bravo");
  });

  it("includes coverage summary text", () => {
    exportScheduleToPDF(sampleShifts);
    const coverageLine = textMock.mock.calls.find(([text]) =>
      (text as string).startsWith("Coverage:"),
    );
    expect(coverageLine?.[0]).toContain("Coverage:");
  });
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
    expect(texts).toContain("Generated on: 2026-06-26 10:00");
  });

  it("renders x of min+ when there is no maximum and x of min–max otherwise", () => {
    exportDistributionReport(sampleReport);
    const [, membersCfg] = autoTableMock.mock.calls[1];
    expect(membersCfg.head[0]).toEqual(["Member", "Assigned", "Min", "Max", "Violations"]);
    expect(membersCfg.body[0][1]).toBe("2 of 1+");
    expect(membersCfg.body[1][1]).toBe("1 of 2–5");
    expect(membersCfg.body[1][4]).toBe("Below minimum (1/2)");
  });

  it("saves a filename derived from the trade name and mode", () => {
    exportDistributionReport(sampleReport);
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock.mock.calls[0][0]).toContain("Starlight_Distribution_Preview");
  });
});
