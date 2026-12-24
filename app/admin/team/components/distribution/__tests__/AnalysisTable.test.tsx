/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

import { AnalysisTable } from "../AnalysisTable";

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

describe("AnalysisTable columns", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("has no export button", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(analysisData)));
    render(<AnalysisTable environmentId="evt-1" onMemberSelect={vi.fn()} selectedMemberId={null} />);
    await screen.findByText("3 of 2–5");
    expect(screen.queryByRole("button", { name: /export/i })).toBeNull();
  });

  it("shows only Member, Assigned and Violations headers with the range in Assigned", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(analysisData)));
    render(
      <AnalysisTable environmentId="evt-1" onMemberSelect={vi.fn()} selectedMemberId={null} />,
    );
    await screen.findByText("3 of 2–5");
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Member", "Assigned", "Violations"]);
  });

  it("shows x of min+ when there is no max", async () => {
    const data = { members: [{ ...analysisData.members[0], maxShifts: null }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(data)));
    render(
      <AnalysisTable environmentId="evt-1" onMemberSelect={vi.fn()} selectedMemberId={null} />,
    );
    expect(await screen.findByText("3 of 2+")).toBeInTheDocument();
  });
});
