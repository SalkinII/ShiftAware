/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const exportMock = vi.fn();
vi.mock("@/lib/utils/export", () => ({
  exportDistributionAnalysisToPDF: (...args: unknown[]) => exportMock(...args),
}));

import { AnalysisTable } from "../components/AnalysisTable";

const analysisData = {
  members: [
    {
      id: "m1",
      alias: "Alice",
      avatarId: "A",
      assignedCount: 3,
      minShifts: 2,
      maxShifts: 5,
      byTemplate: {},
      violations: [],
    },
  ],
};

function jsonResponse(body: unknown) {
  return { ok: true, json: async () => ({ data: body }) } as Response;
}

describe("AnalysisTable export", () => {
  beforeEach(() => {
    exportMock.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(analysisData)),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exports the loaded analysis data to PDF when the export button is clicked", async () => {
    render(
      <AnalysisTable
        environmentId="evt-1"
        eventName="Starlight"
        onMemberSelect={vi.fn()}
        selectedMemberId={null}
      />,
    );

    const button = await screen.findByRole("button", { name: /export pdf/i });
    fireEvent.click(button);

    expect(exportMock).toHaveBeenCalledWith("Starlight", analysisData.members);
  });
});

describe("AnalysisTable columns", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows only Member, Assigned and Violations headers with the range in Assigned", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(analysisData)));
    render(
      <AnalysisTable environmentId="evt-1" eventName="S" onMemberSelect={vi.fn()} selectedMemberId={null} />,
    );
    await screen.findByText("3 of 2–5");
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Member", "Assigned", "Violations"]);
  });

  it("shows x of min+ when there is no max", async () => {
    const data = { members: [{ ...analysisData.members[0], maxShifts: null }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(data)));
    render(
      <AnalysisTable environmentId="evt-1" eventName="S" onMemberSelect={vi.fn()} selectedMemberId={null} />,
    );
    expect(await screen.findByText("3 of 2+")).toBeInTheDocument();
  });
});
