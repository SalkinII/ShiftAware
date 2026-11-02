/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TradeList } from "@/app/admin/setup/components/TradeList";
import { formatEnvironmentDateRange } from "@/lib/contexts/EnvironmentContext";

const ctx = vi.hoisted(() => ({
  selectedEnvironmentId: null as string | null,
  environments: [] as Array<Record<string, unknown>>,
  setSelectedEnvironmentId: (() => {}) as (id: string | null) => void,
}));

vi.mock("@/lib/contexts/EnvironmentContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contexts/EnvironmentContext")>();
  return {
    ...actual,
    useEnvironmentContext: () => ({
      selectedEnvironmentId: ctx.selectedEnvironmentId,
      selectedEnvironment: ctx.environments.find((e) => e.id === ctx.selectedEnvironmentId) ?? null,
      environments: ctx.environments,
      loading: false,
      refreshEnvironments: vi.fn(),
      setSelectedEnvironmentId: ctx.setSelectedEnvironmentId,
    }),
  };
});

const bar = {
  id: "env-bar",
  name: "Bar",
  festivalId: "fest-1",
  status: "PLANNING",
  startDate: "2026-06-20T00:00:00.000Z",
  endDate: "2026-06-22T00:00:00.000Z",
};
const gate = {
  id: "env-gate",
  name: "Gate",
  festivalId: "fest-1",
  status: "ACTIVE",
  startDate: "2026-06-21T00:00:00.000Z",
  endDate: "2026-06-24T00:00:00.000Z",
};
const stage = {
  id: "env-stage",
  name: "Stage",
  festivalId: "fest-2",
  status: "PLANNING",
  startDate: "2026-07-01T00:00:00.000Z",
  endDate: "2026-07-03T00:00:00.000Z",
};

describe("TradeList", () => {
  beforeEach(() => {
    ctx.selectedEnvironmentId = null;
    ctx.environments = [bar, gate, stage];
    ctx.setSelectedEnvironmentId = vi.fn();
  });

  it("lists only the festival's trades with dates and status", () => {
    render(<TradeList festivalId="fest-1" onNew={vi.fn()} />);

    expect(screen.getByRole("button", { name: /Bar/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Gate/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Stage/ })).toBeNull();
    expect(screen.getByText(formatEnvironmentDateRange(bar.startDate, bar.endDate))).toBeTruthy();
    expect(screen.getByText(/active/i)).toBeTruthy();
  });

  it("selecting a trade in the list selects it in the header context", () => {
    render(<TradeList festivalId="fest-1" onNew={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Gate/ }));

    expect(ctx.setSelectedEnvironmentId).toHaveBeenCalledWith("env-gate");
  });

  it("highlights the trade selected in the header", () => {
    ctx.selectedEnvironmentId = "env-gate";
    render(<TradeList festivalId="fest-1" onNew={vi.fn()} />);

    expect(screen.getByRole("button", { name: /Gate/ }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("button", { name: /Bar/ }).getAttribute("aria-current")).toBeNull();
  });

  it("+ New trade asks for a new trade", () => {
    const onNew = vi.fn();
    render(<TradeList festivalId="fest-1" onNew={onNew} />);

    fireEvent.click(screen.getByRole("button", { name: "+ New trade" }));

    expect(onNew).toHaveBeenCalled();
  });
});
