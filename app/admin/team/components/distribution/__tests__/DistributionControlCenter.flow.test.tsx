/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const toastError = vi.fn();
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({
    error: toastError,
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    showToast: vi.fn(),
  }),
}));

const exportMock = vi.fn();
vi.mock("@/lib/utils/export", () => ({
  exportDistributionAnalysisToPDF: (...args: unknown[]) => exportMock(...args),
}));

// Stand-ins: the heatmap exposes the lifted selection and counts its mounts
// (a remount is how the control center makes it reload), the analysis table is inert.
const heatmapMounts = vi.fn();
vi.mock("../DistributionHeatmap", () => ({
  DistributionHeatmap: ({
    selectedMemberIds,
    onSelectedMemberIdsChange,
    preview,
  }: {
    selectedMemberIds: Set<string>;
    onSelectedMemberIdsChange: (ids: Set<string>) => void;
    preview: unknown;
  }) => {
    React.useEffect(() => {
      heatmapMounts();
    }, []);
    return (
    <div>
      <button
        onClick={() => onSelectedMemberIdsChange(new Set(["m1", "m2"]))}
      >
        tick two
      </button>
      <span data-testid="has-preview">{preview ? "yes" : "no"}</span>
      <span data-testid="selected-count">{selectedMemberIds.size}</span>
    </div>
    );
  },
}));
vi.mock("../AnalysisTable", () => ({
  AnalysisTable: () => null,
}));

import { DistributionControlCenter } from "../DistributionControlCenter";

const previewBody = {
  dryRun: true,
  scope: null,
  seed: 42,
  inputHash: "hash-1",
  assignments: [{ shiftId: "s1", teamMemberId: "m1", role: "TEAM_MEMBER" }],
  violations: [],
  ruleMatchSummaries: [],
  memberAliases: {},
  shiftCoverage: {},
};

function json(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

let fetchMock: ReturnType<typeof vi.fn>;

function renderCenter(status = "ASSIGNING") {
  return render(
    <DistributionControlCenter
      environmentId="env-1"
      eventStatus={status}
      eventName="Test Event"
    />,
  );
}

function lastBody(): Record<string, unknown> {
  const call = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
  return JSON.parse(call[1].body);
}

describe("DistributionControlCenter – preview and commit flow", () => {
  beforeEach(() => {
    toastError.mockReset();
    heatmapMounts.mockReset();
    exportMock.mockReset();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("disables preview outside Assigning, explains why, and keeps Export PDF enabled", () => {
    renderCenter("PLANNING");
    expect(screen.getByRole("button", { name: "Preview all" })).toBeDisabled();
    expect(
      screen.getByText("Algorithm can only run when trade status is Assigning"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export PDF" })).toBeEnabled();
  });

  it("previews everything without a scope when no member is ticked", async () => {
    fetchMock.mockResolvedValue(json(200, { data: previewBody }));
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Preview all" }));
    await screen.findByRole("button", { name: "Commit preview" });
    expect(lastBody()).toEqual({ environmentId: "env-1", dryRun: true });
    expect("scope" in lastBody()).toBe(false);
  });

  it("previews only the ticked members", async () => {
    fetchMock.mockResolvedValue(json(200, { data: previewBody }));
    renderCenter();
    fireEvent.click(screen.getByText("tick two"));
    fireEvent.click(screen.getByRole("button", { name: "Preview 2 selected" }));
    await screen.findByRole("button", { name: "Commit preview" });
    expect((lastBody().scope as { memberIds: string[] }).memberIds.sort()).toEqual([
      "m1",
      "m2",
    ]);
  });

  it("commits with the seed and input hash of the preview", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { data: previewBody }))
      .mockResolvedValueOnce(json(200, { data: { dryRun: false } }));
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Preview all" }));
    fireEvent.click(await screen.findByRole("button", { name: "Commit preview" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(lastBody()).toMatchObject({
      environmentId: "env-1",
      dryRun: false,
      seed: 42,
      inputHash: "hash-1",
    });
    expect(await screen.findByRole("button", { name: "Preview all" })).toBeInTheDocument();
  });

  it("discards the preview without a request", async () => {
    fetchMock.mockResolvedValue(json(200, { data: previewBody }));
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Preview all" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Preview all" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Commit preview" })).toBeNull();
  });

  it("clears the ticks on Discard and the button reads Preview all again", async () => {
    fetchMock.mockResolvedValue(json(200, { data: previewBody }));
    renderCenter();
    fireEvent.click(screen.getByText("tick two"));
    fireEvent.click(screen.getByRole("button", { name: "Preview 2 selected" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    expect(screen.getByTestId("selected-count")).toHaveTextContent("0");
    expect(screen.getByRole("button", { name: "Preview all" })).toBeInTheDocument();
  });

  it("clears the ticks and remounts the heatmap after a 409 commit", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { data: previewBody }))
      .mockResolvedValueOnce(
        json(409, { error: "ConflictError", message: "Data changed since preview, preview again" }),
      );
    renderCenter();
    fireEvent.click(screen.getByText("tick two"));
    fireEvent.click(screen.getByRole("button", { name: "Preview 2 selected" }));
    const commitButton = await screen.findByRole("button", { name: "Commit preview" });
    expect(heatmapMounts).toHaveBeenCalledTimes(1);
    fireEvent.click(commitButton);
    await waitFor(() => expect(heatmapMounts).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("selected-count")).toHaveTextContent("0");
    expect(screen.getByRole("button", { name: "Preview all" })).toBeInTheDocument();
  });

  it("exports the analysis members of the trade as PDF", async () => {
    const members = [{ id: "m1", alias: "Alice" }];
    fetchMock.mockResolvedValue(json(200, { data: { members } }));
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    await waitFor(() => expect(exportMock).toHaveBeenCalledWith("Test Event", members));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/environments/env-1/distribution/analysis");
  });

  it("shows the server message as a toast when the PDF data cannot be fetched", async () => {
    fetchMock.mockResolvedValue(json(500, { error: "Error", message: "Analysis unavailable" }));
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Analysis unavailable"));
    expect(exportMock).not.toHaveBeenCalled();
  });

  it.each([
    [409, "Data changed since preview, preview again"],
    [400, "Algorithm can only run when trade status is Assigning"],
  ])("shows the server message on a %i commit failure and drops the preview", async (status, message) => {
    fetchMock
      .mockResolvedValueOnce(json(200, { data: previewBody }))
      .mockResolvedValueOnce(json(status, { error: "Error", message }));
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Preview all" }));
    fireEvent.click(await screen.findByRole("button", { name: "Commit preview" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(message));
    expect(await screen.findByRole("button", { name: "Preview all" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Commit preview" })).toBeNull();
    expect(screen.getByTestId("has-preview")).toHaveTextContent("no");
  });

  it("does not use window.confirm when committing", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    fetchMock
      .mockResolvedValueOnce(json(200, { data: previewBody }))
      .mockResolvedValueOnce(json(200, { data: { dryRun: false } }));
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Preview all" }));
    fireEvent.click(await screen.findByRole("button", { name: "Commit preview" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});
