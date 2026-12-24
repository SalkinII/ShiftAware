/**
 * @vitest-environment jsdom
 */
process.env.TZ = "UTC";

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
const exportMock = vi.fn();
vi.mock("@/lib/utils/export", () => ({
  exportDistributionReport: (...args: unknown[]) => exportMock(...args),
}));

import { DistributionHeatmap } from "../DistributionHeatmap";

const heatmapData = {
  shifts: [
    {
      id: "s1",
      templateId: "tpl-1",
      template: { id: "tpl-1", name: "Mobile Night" },
      startTime: "2026-08-01T08:00:00.000Z",
      endTime: "2026-08-01T16:00:00.000Z",
      capacity: 2,
      requiredRoles: [],
    },
  ],
  members: [{ id: "m1", alias: "Alice", attributes: {} }],
  assignments: [],
  preferences: [],
  config: {},
  allocationRules: [],
};

function jsonResponse(body: unknown) {
  return {
    ok: true,
    json: async () => ({ data: body }),
  } as Response;
}

describe("DistributionHeatmap", () => {
  beforeEach(() => {
    exportMock.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(heatmapData)),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not select the member row when clicking an eligible cell", async () => {
    const onMemberSelect = vi.fn();
    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={onMemberSelect}
      />,
    );

    const cell = await screen.findByTitle("eligible");
    fireEvent.click(cell);

    expect(onMemberSelect).not.toHaveBeenCalled();
  });

  it("distinguishes same-day shifts by time and template in the column header", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          shifts: [
            {
              id: "s1",
              templateId: "tpl-1",
              template: { id: "tpl-1", name: "Mobile Night" },
              startTime: "2026-08-01T08:00:00.000Z",
              endTime: "2026-08-01T16:00:00.000Z",
              capacity: 2,
              requiredRoles: [],
            },
            {
              id: "s2",
              templateId: null,
              template: null,
              startTime: "2026-08-01T16:00:00.000Z",
              endTime: "2026-08-01T22:00:00.000Z",
              capacity: 2,
              requiredRoles: [],
            },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    const s1Start = new Date("2026-08-01T08:00:00.000Z").toLocaleTimeString(
      "en-GB",
      { hour: "2-digit", minute: "2-digit" },
    );
    const s2Start = new Date("2026-08-01T16:00:00.000Z").toLocaleTimeString(
      "en-GB",
      { hour: "2-digit", minute: "2-digit" },
    );
    expect(await screen.findByText(s1Start)).toBeInTheDocument();
    expect(screen.getByText(s2Start)).toBeInTheDocument();

    const headers = screen.getAllByRole("columnheader");
    const shiftHeaders = headers.filter((h) => h.title);
    expect(shiftHeaders.find((h) => h.title.includes("Mobile Night"))).toBeTruthy();
    expect(shiftHeaders.find((h) => h.title.includes("Unassigned"))).toBeTruthy();
  });

  it("lists template names plus Unassigned in the template filter, never a raw enum value", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          shifts: [
            {
              id: "s1",
              templateId: "tpl-1",
              template: { id: "tpl-1", name: "Mobile Night" },
              startTime: "2026-08-01T08:00:00.000Z",
              endTime: "2026-08-01T16:00:00.000Z",
              capacity: 2,
              requiredRoles: [],
            },
            {
              id: "s2",
              templateId: null,
              template: null,
              startTime: "2026-08-01T16:00:00.000Z",
              endTime: "2026-08-01T22:00:00.000Z",
              capacity: 2,
              requiredRoles: [],
            },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    await screen.findByText("Alice");
    const options = screen
      .getAllByRole("option")
      .map((o) => o.textContent)
      .filter((t): t is string => !!t);
    expect(options).toContain("Mobile Night");
    expect(options).toContain("Unassigned");
    expect(options.some((t) => /[A-Z]+_[A-Z]+/.test(t))).toBe(false);
  });

  it("filters members by name search", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          members: [
            { id: "m1", alias: "Alice", attributes: {} },
            { id: "m2", alias: "Bob", attributes: {} },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    await screen.findByText("Alice");
    expect(screen.getByText("Bob")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Search member..."), {
      target: { value: "ali" },
    });

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.queryByText("Bob")).not.toBeInTheDocument();
  });

  it("filters members by attribute value", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          members: [
            { id: "m1", alias: "Alice", attributes: { role: "medic" } },
            { id: "m2", alias: "Bob", attributes: { role: "driver" } },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    await screen.findByText("Alice");

    fireEvent.change(screen.getByLabelText("Attribute"), {
      target: { value: "role" },
    });
    fireEvent.change(screen.getByLabelText("Attribute value"), {
      target: { value: "medic" },
    });

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.queryByText("Bob")).not.toBeInTheDocument();
  });

  it("does not render a static text legend (state info is already in each cell's hover tooltip)", async () => {
    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    await screen.findByText("Alice");
    expect(screen.queryByText(/blocked ·/)).not.toBeInTheDocument();
  });

  it("offers True/False options for a BOOLEAN attribute even if no member has set it yet", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          members: [{ id: "m1", alias: "Alice", attributes: {} }],
          attributeDefinitions: [
            { id: "d1", name: "can_drive", type: "BOOLEAN", options: [] },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    await screen.findByText("Alice");
    fireEvent.change(screen.getByLabelText("Attribute"), {
      target: { value: "can_drive" },
    });

    const valueSelect = screen.getByLabelText("Attribute value") as HTMLSelectElement;
    const optionValues = Array.from(valueSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(["all", "true", "false"]);
  });

  it("offers the attribute definition's full option list for a SELECT attribute, not just observed values", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          members: [{ id: "m1", alias: "Alice", attributes: { role: "medic" } }],
          attributeDefinitions: [
            {
              id: "d1",
              name: "role",
              type: "SELECT",
              options: ["medic", "driver", "security"],
            },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    await screen.findByText("Alice");
    fireEvent.change(screen.getByLabelText("Attribute"), {
      target: { value: "role" },
    });

    const valueSelect = screen.getByLabelText("Attribute value") as HTMLSelectElement;
    const optionValues = Array.from(valueSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(["all", "medic", "driver", "security"]);
  });

  it("filters members by a BOOLEAN attribute value", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          members: [
            { id: "m1", alias: "Alice", attributes: { can_drive: true } },
            { id: "m2", alias: "Bob", attributes: { can_drive: false } },
          ],
          attributeDefinitions: [
            { id: "d1", name: "can_drive", type: "BOOLEAN", options: [] },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    await screen.findByText("Alice");
    fireEvent.change(screen.getByLabelText("Attribute"), {
      target: { value: "can_drive" },
    });
    fireEvent.change(screen.getByLabelText("Attribute value"), {
      target: { value: "true" },
    });

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.queryByText("Bob")).not.toBeInTheDocument();
  });

  it("does not disable a blocked cell (admin can still click it)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          config: { balanceThresholds: { maxShiftsPerPerson: 0 } },
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    const cell = await screen.findByTitle(/blocked/);
    expect(cell).not.toBeDisabled();
  });

  it("asks for confirmation naming the reason, and does not assign when cancelled", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ...heatmapData,
        config: { balanceThresholds: { maxShiftsPerPerson: 0 } },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("confirm", vi.fn().mockReturnValue(false));

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    const cell = await screen.findByTitle(/blocked/);
    fireEvent.click(cell);

    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining("maximum shift count"),
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/assignments",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("assigns the member anyway when the override is confirmed", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ...heatmapData,
        config: { balanceThresholds: { maxShiftsPerPerson: 0 } },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    const cell = await screen.findByTitle(/blocked/);
    fireEvent.click(cell);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/assignments",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("still selects the member when clicking the member name", async () => {
    const onMemberSelect = vi.fn();
    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={onMemberSelect}
      />,
    );

    const name = await screen.findByText("Alice");
    fireEvent.click(name);

    expect(onMemberSelect).toHaveBeenCalledWith("m1");
  });

  it("renders a cross-event-conflicted cell as blocked", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          shifts: [{ ...heatmapData.shifts[0], environmentId: "evt-1" }],
          crossEventAssignments: [
            {
              memberId: "m1",
              shift: {
                id: "x",
                environmentId: "evt-2",
                startTime: "2026-08-01T09:00:00.000Z",
                endTime: "2026-08-01T12:00:00.000Z",
              },
            },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    const cell = await screen.findByTitle(/blocked/);
    expect(cell.title).toContain("another trade");
  });

  it("renders an outside-availability cell as blocked", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          members: [
            {
              id: "m1",
              alias: "Alice",
              attributes: {
                availability: JSON.stringify({
                  availabilityWindows: [
                    { arriveAfter: "2026-08-02T00:00:00.000Z", leaveBefore: "2026-08-03T00:00:00.000Z" },
                  ],
                }),
              },
            },
          ],
          attributeDefinitions: [{ id: "d1", name: "availability", type: "TIME_CONSTRAINT" }],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    const cell = await screen.findByTitle(/blocked/);
    expect(cell.title).toContain("not present");
  });

  it("does not count a non-overlapping cross-event assignment toward maxShiftsPerPerson", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          shifts: [{ ...heatmapData.shifts[0], environmentId: "evt-1" }],
          config: { balanceThresholds: { maxShiftsPerPerson: 1 } },
          crossEventAssignments: [
            {
              memberId: "m1",
              shift: {
                id: "x",
                environmentId: "evt-2",
                startTime: "2026-08-02T09:00:00.000Z",
                endTime: "2026-08-02T12:00:00.000Z",
              },
            },
          ],
        }),
      ),
    );

    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    expect(await screen.findByTitle("eligible")).toBeInTheDocument();
  });

  it("shows the column header date as en-GB, not US month/day", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...heatmapData,
          shifts: [
            {
              ...heatmapData.shifts[0],
              startTime: "2026-06-21T07:45:00.000Z",
              endTime: "2026-06-21T13:45:00.000Z",
            },
          ],
        }),
      ),
    );
    const { container } = render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );

    await screen.findByTitle("eligible");
    const header = container.querySelector("thead")!;
    expect(header.textContent).toContain("Sun 21 Jun");
    expect(header.textContent).not.toContain("6/21");
  });

  it("exports a final report without a seed when no preview is open", async () => {
    render(
      <DistributionHeatmap
        environmentId="evt-1"
        tradeName="Starlight"
        preview={null}
        selectedMemberIds={new Set<string>()}
        onSelectedMemberIdsChange={() => {}}
        highlightMemberId={null}
        onMemberSelect={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Export PDF" }));
    expect(exportMock).toHaveBeenCalledTimes(1);
    expect(exportMock.mock.calls[0][0]).toMatchObject({
      mode: "final",
      seed: null,
      tradeName: "Starlight",
    });
  });

  describe("with a preview open", () => {
    const shift = (id: string, h: number) => ({
      id,
      templateId: "tpl-1",
      template: { id: "tpl-1", name: "Mobile Night" },
      startTime: `2026-08-0${h}T08:00:00.000Z`,
      endTime: `2026-08-0${h}T16:00:00.000Z`,
      capacity: 3,
      requiredRoles: [],
    });
    const previewData = {
      ...heatmapData,
      shifts: [shift("s1", 1), shift("s2", 2)],
      members: [
        { id: "A", alias: "Alice", attributes: {} },
        { id: "B", alias: "Bob", attributes: {} },
        { id: "C", alias: "Cara", attributes: {} },
      ],
      assignments: [
        { id: "a-b2", teamMemberId: "B", shiftId: "s2" },
        { id: "a-c2", teamMemberId: "C", shiftId: "s2" },
      ],
    };
    const preview = {
      dryRun: true as const,
      scope: { memberIds: ["A", "B"] },
      seed: 1,
      inputHash: "h",
      assignments: [{ shiftId: "s1", teamMemberId: "A", role: "TEAM_MEMBER" }],
      violations: [
        { kind: "capacity" as const, shiftId: "s2", detail: "Shift s2 is understaffed" },
      ],
      ruleMatchSummaries: ["Rule X excluded 2 members"],
      memberAliases: { A: "Alice", B: "Bob" },
      shiftCoverage: {
        s1: { assigned: 3, capacity: 3 },
        s2: { assigned: 1, capacity: 3 },
      },
    };

    function renderPreview(onSelectedChange = vi.fn()) {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(previewData));
      vi.stubGlobal("fetch", fetchMock);
      const view = render(
        <DistributionHeatmap
          environmentId="evt-1"
          tradeName="Starlight"
          preview={preview}
          selectedMemberIds={new Set<string>()}
          onSelectedMemberIdsChange={onSelectedChange}
          highlightMemberId={null}
          onMemberSelect={vi.fn()}
        />,
      );
      return { fetchMock, ...view };
    }

    function cell(container: HTMLElement, memberAlias: string, shiftIndex: number) {
      const row = screen.getByText(memberAlias).closest("tr")!;
      return row.querySelectorAll("button")[shiftIndex] as HTMLButtonElement;
    }

    it("marks proposed and dropped cells and leaves out-of-scope members alone", async () => {
      const { container } = renderPreview();
      await screen.findByText("Alice");

      const proposed = cell(container, "Alice", 0);
      expect(proposed.dataset.state).toBe("proposed");
      expect(proposed.title).toBe("proposed by preview");
      const dropped = cell(container, "Bob", 1);
      expect(dropped.dataset.state).toBe("dropped");
      expect(dropped.title).toBe("dropped by preview");
      // Cara is outside the scope and keeps her normal state
      expect(cell(container, "Cara", 1).dataset.state).toBe("assigned");
    });

    it("marks a pair in both as kept", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(previewData)));
      const { container } = render(
        <DistributionHeatmap
          environmentId="evt-1"
          tradeName="Starlight"
          preview={{
            ...preview,
            scope: null,
            assignments: [{ shiftId: "s2", teamMemberId: "B", role: "TEAM_MEMBER" }],
          }}
          selectedMemberIds={new Set<string>()}
          onSelectedMemberIdsChange={() => {}}
          highlightMemberId={null}
          onMemberSelect={vi.fn()}
        />,
      );
      await screen.findByText("Bob");
      const kept = cell(container, "Bob", 1);
      expect(kept.dataset.state).toBe("kept");
      expect(kept.title).toBe("kept by preview");
      // null scope means everyone is in scope, so Cara's booking is dropped
      expect(cell(container, "Cara", 1).dataset.state).toBe("dropped");
    });

    it("sends no request on cell click and disables member checkboxes", async () => {
      const { fetchMock, container } = renderPreview();
      await screen.findByText("Alice");
      const callsBefore = fetchMock.mock.calls.length;

      fireEvent.click(cell(container, "Alice", 0));
      fireEvent.click(cell(container, "Bob", 1));
      fireEvent.click(cell(container, "Cara", 1));

      expect(fetchMock.mock.calls.length).toBe(callsBefore);
      for (const cb of screen.getAllByRole("checkbox")) expect(cb).toBeDisabled();
    });

    it("shows the summary bar with filled count, open slots, violations and rule summaries", async () => {
      renderPreview();
      const bar = await screen.findByTestId("preview-summary-bar");
      expect(bar.textContent).toContain("filled 1/2");
      expect(bar.textContent).toContain("open slots 2");
      expect(bar.textContent).toContain("Shift s2 is understaffed");
      expect(bar.textContent).toContain("Rule X excluded 2 members");
    });

    it("exports a preview report with the seed when a preview is open", async () => {
      renderPreview();
      await screen.findByText("Alice");
      fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
      expect(exportMock).toHaveBeenCalledTimes(1);
      const report = exportMock.mock.calls[0][0];
      expect(report).toMatchObject({ mode: "preview", seed: 1, tradeName: "Starlight" });
    });

    it("shows the summary bar only while a preview is open", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(previewData)));
      const props = {
        environmentId: "evt-1",
        tradeName: "Starlight",
        selectedMemberIds: new Set<string>(),
        onSelectedMemberIdsChange: () => {},
        highlightMemberId: null,
        onMemberSelect: vi.fn(),
      };
      const { rerender } = render(<DistributionHeatmap {...props} preview={preview} />);
      expect(await screen.findByTestId("preview-summary-bar")).toBeInTheDocument();

      rerender(<DistributionHeatmap {...props} preview={null} />);
      expect(screen.queryByTestId("preview-summary-bar")).not.toBeInTheDocument();
    });

    it("counts only assignable shifts in the filled denominator", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          jsonResponse({
            ...previewData,
            shifts: [...previewData.shifts, { ...shift("s3", 3), capacity: 0 }],
          }),
        ),
      );
      render(
        <DistributionHeatmap
          environmentId="evt-1"
          tradeName="Starlight"
          preview={preview}
          selectedMemberIds={new Set<string>()}
          onSelectedMemberIdsChange={() => {}}
          highlightMemberId={null}
          onMemberSelect={vi.fn()}
        />,
      );
      const bar = await screen.findByTestId("preview-summary-bar");
      expect(bar.textContent).toContain("filled 1/2");
    });
  });
});
