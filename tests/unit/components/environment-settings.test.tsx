/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EnvironmentSettings } from "@/app/admin/setup/components/EnvironmentSettings";

const ctx = vi.hoisted(() => ({
  selectedEnvironmentId: null as string | null,
  environments: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/contexts/EnvironmentContext", () => ({
  useEnvironmentContext: () => ({
    selectedEnvironmentId: ctx.selectedEnvironmentId,
    selectedEnvironment: ctx.environments[0] ?? null,
    environments: ctx.environments,
    loading: false,
    refreshEnvironments: vi.fn(),
    setSelectedEnvironmentId: vi.fn(),
  }),
}));
vi.mock("@/lib/auth-client", () => ({
  useAuthSummary: () => ({
    authenticated: true,
    roles: [],
    accessibleEnvironmentIds: "all",
    festivalAdminIds: [],
    tradeAdminIds: [],
    isAdmin: false,
    loading: false,
  }),
}));
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/ui/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

const fest1 = { id: "fest-1", startDate: "2026-06-20T00:00:00.000Z", endDate: "2026-06-24T00:00:00.000Z" };
const fest2 = { id: "fest-2", startDate: "2026-07-01T00:00:00.000Z", endDate: "2026-07-05T00:00:00.000Z" };

const bar = {
  id: "env-bar",
  name: "Bar",
  festivalId: "fest-1",
  status: "PLANNING",
  startDate: "2026-07-01T00:00:00.000Z",
  endDate: "2026-07-03T00:00:00.000Z",
};

const stage = {
  id: "env-stage",
  name: "Stage",
  festivalId: "fest-2",
  status: "PLANNING",
  startDate: "2026-07-01T00:00:00.000Z",
  endDate: "2026-07-03T00:00:00.000Z",
};

describe("EnvironmentSettings", () => {
  beforeEach(() => {
    ctx.selectedEnvironmentId = null;
    ctx.environments = [];
  });

  it("labels the submit button Create Environment while creating one", () => {
    render(<EnvironmentSettings festival={fest1} mode="new" onDone={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Create Environment" })).toBeTruthy();
  });

  it("a new trade starts with the festival's dates", () => {
    render(<EnvironmentSettings festival={fest1} mode="new" onDone={vi.fn()} />);

    expect((screen.getByLabelText(/Start Date/) as HTMLInputElement).value).toBe("2026-06-20");
    expect((screen.getByLabelText(/End Date/) as HTMLInputElement).value).toBe("2026-06-24");
  });

  it("with no trade selected there is no editable form", () => {
    render(<EnvironmentSettings festival={fest1} mode="edit" onDone={vi.fn()} />);

    expect(screen.queryByRole("button", { name: /Update/ })).toBeNull();
    expect(screen.queryByLabelText(/Environment Name/)).toBeNull();
    expect(screen.queryByText(/Select an environment from the header/)).toBeNull();
  });

  it("renders nothing for a selected trade of another festival", () => {
    ctx.selectedEnvironmentId = "env-stage";
    ctx.environments = [bar, stage];
    render(<EnvironmentSettings festival={fest1} mode="edit" onDone={vi.fn()} />);

    expect(screen.queryByLabelText(/Environment Name/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Update/ })).toBeNull();
  });

  it("offers no separate attribute page; questions are set up in the setup tab", () => {
    ctx.selectedEnvironmentId = "env-bar";
    ctx.environments = [bar];
    render(<EnvironmentSettings festival={fest1} mode="edit" onDone={vi.fn()} />);

    expect(screen.queryByRole("link", { name: "Manage attribute questions" })).toBeNull();
  });

  it("shows the newly selected trade's values when the selection moves to another festival", () => {
    ctx.selectedEnvironmentId = "env-bar";
    ctx.environments = [bar, stage];
    const { rerender } = render(<EnvironmentSettings festival={fest1} mode="edit" onDone={vi.fn()} />);
    expect(screen.getByDisplayValue("Bar")).toBeTruthy();

    ctx.selectedEnvironmentId = "env-stage";
    rerender(<EnvironmentSettings festival={fest2} mode="edit" onDone={vi.fn()} />);

    expect(screen.getByDisplayValue("Stage")).toBeTruthy();
    expect(screen.queryByDisplayValue("Bar")).toBeNull();
  });

  it("save targets the environment whose values the form shows", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: { id: "env-stage" } }), { status: 200 }),
    );
    ctx.selectedEnvironmentId = "env-bar";
    ctx.environments = [bar, stage];
    const { rerender } = render(<EnvironmentSettings festival={fest1} mode="edit" onDone={vi.fn()} />);

    ctx.selectedEnvironmentId = "env-stage";
    rerender(<EnvironmentSettings festival={fest2} mode="edit" onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Update Environment" }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/environments/env-stage");
    expect(JSON.parse(String(init?.body)).name).toBe("Stage");
    fetchSpy.mockRestore();
  });

  it("creating posts the festival id and never a PUT", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: { id: "env-new" } }), { status: 201 }),
    );
    const onDone = vi.fn();
    render(<EnvironmentSettings festival={fest1} mode="new" onDone={onDone} />);

    fireEvent.change(screen.getByLabelText(/Environment Name/), { target: { value: "Kiosk" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Environment" }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/environments");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toMatchObject({ name: "Kiosk", festivalId: "fest-1", startDate: "2026-06-20" });
    fetchSpy.mockRestore();
  });
});
