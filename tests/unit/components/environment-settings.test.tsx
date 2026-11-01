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
    isAdmin: false,
    loading: false,
  }),
}));
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/ui/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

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
    render(<EnvironmentSettings festivalId="fest-1" />);

    fireEvent.click(screen.getByRole("button", { name: "+ New Environment" }));

    expect(screen.getByRole("button", { name: "Create Environment" })).toBeTruthy();
  });

  it("links the selected environment to its attribute questions", () => {
    ctx.selectedEnvironmentId = "env-bar";
    ctx.environments = [bar];
    render(<EnvironmentSettings festivalId="fest-1" />);

    const link = screen.getByRole("link", { name: "Manage attribute questions" });

    expect(link.getAttribute("href")).toBe("/admin/environments/env-bar/attributes");
  });

  it("resets the form when the selected environment belongs to another festival", () => {
    ctx.selectedEnvironmentId = "env-bar";
    ctx.environments = [bar, stage];
    const { rerender } = render(<EnvironmentSettings festivalId="fest-1" />);
    expect(screen.getByDisplayValue("Bar")).toBeTruthy();

    ctx.selectedEnvironmentId = "env-stage";
    rerender(<EnvironmentSettings festivalId="fest-1" />);

    expect(screen.getByDisplayValue("Stage")).toBeTruthy();
    expect(screen.queryByDisplayValue("Bar")).toBeNull();
  });

  it("save targets the environment whose values the form shows", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: { id: "env-stage" } }), { status: 200 }),
    );
    ctx.selectedEnvironmentId = "env-bar";
    ctx.environments = [bar, stage];
    const { rerender } = render(<EnvironmentSettings festivalId="fest-1" />);

    ctx.selectedEnvironmentId = "env-stage";
    rerender(<EnvironmentSettings festivalId="fest-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Update Environment" }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/environments/env-stage");
    expect(JSON.parse(String(init?.body)).name).toBe("Stage");
    fetchSpy.mockRestore();
  });
});
