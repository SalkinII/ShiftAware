/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PasswordSetting } from "@/components/ui/PasswordSetting";
import { FestivalForm } from "@/app/admin/setup/components/FestivalForm";
import { EnvironmentSettings } from "@/app/admin/setup/components/EnvironmentSettings";

const auth = vi.hoisted(() => ({
  summary: {
    authenticated: true,
    roles: [] as string[],
    accessibleEnvironmentIds: "all" as string[] | "all",
    festivalAdminIds: [] as string[],
    isAdmin: false,
    loading: false,
  },
}));

vi.mock("@/lib/auth-client", () => ({ useAuthSummary: () => auth.summary }));

const ctx = vi.hoisted(() => ({
  selectedEnvironmentId: "env-bar" as string | null,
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
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/ui/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

const festival = {
  id: "fest-1",
  name: "Summer Fest",
  startDate: "2026-07-01T00:00:00.000Z",
  endDate: "2026-07-04T00:00:00.000Z",
  adminPasswordSet: false,
};
const bar = {
  id: "env-bar",
  name: "Bar",
  festivalId: "fest-1",
  status: "PLANNING",
  startDate: "2026-07-01T00:00:00.000Z",
  endDate: "2026-07-02T00:00:00.000Z",
  adminPasswordSet: false,
  memberPasswordSet: false,
};

beforeEach(() => {
  auth.summary.roles = [];
  auth.summary.festivalAdminIds = [];
  ctx.environments = [bar];
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [festival] }), { status: 200 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("festival admin password field", () => {
  it("shows for the global admin", async () => {
    auth.summary.roles = ["global"];

    render(<FestivalForm selectedFestivalId="fest-1" onSelect={vi.fn()} />);

    expect(await screen.findByLabelText("Festival admin password")).toBeTruthy();
  });

  it("is hidden from a festival admin", async () => {
    auth.summary.roles = ["festivalAdmin"];
    auth.summary.festivalAdminIds = ["fest-1"];

    render(<FestivalForm selectedFestivalId="fest-1" onSelect={vi.fn()} />);

    expect(await screen.findByLabelText("Festival name")).toBeTruthy();
    expect(screen.queryByLabelText("Festival admin password")).toBeNull();
  });
});

describe("trade password fields", () => {
  it("show for a festival admin of the trade's festival", () => {
    auth.summary.roles = ["festivalAdmin"];
    auth.summary.festivalAdminIds = ["fest-1"];

    render(<EnvironmentSettings festivalId="fest-1" />);

    expect(screen.getByLabelText("Trade admin password")).toBeTruthy();
    expect(screen.getByLabelText("Member password")).toBeTruthy();
  });

  it("are hidden from a trade admin", () => {
    auth.summary.roles = ["envAdmin"];

    render(<EnvironmentSettings festivalId="fest-1" />);

    expect(screen.queryByLabelText("Trade admin password")).toBeNull();
    expect(screen.queryByLabelText("Member password")).toBeNull();
  });
});

describe("PasswordSetting", () => {
  it("shows the input when no password is set", () => {
    render(<PasswordSetting label="Pw" isSet={false} value="" onChange={vi.fn()} />);

    expect(screen.getByLabelText("Pw")).toBeTruthy();
    expect(screen.queryByText("Set ✓")).toBeNull();
  });

  it("shows Set and Reset, no input, when a password is set", () => {
    render(<PasswordSetting label="Pw" isSet value="" onChange={vi.fn()} />);

    expect(screen.getByText("Set ✓")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset" })).toBeTruthy();
    expect(screen.queryByLabelText("Pw")).toBeNull();
  });

  it("Reset shows an empty input and Cancel", () => {
    render(<PasswordSetting label="Pw" isSet value="" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));

    expect((screen.getByLabelText("Pw") as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("Cancel hides the input and clears the value", () => {
    const onChange = vi.fn();
    render(<PasswordSetting label="Pw" isSet value="" onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onChange).toHaveBeenCalledWith("");
    expect(screen.queryByLabelText("Pw")).toBeNull();
    expect(screen.getByText("Set ✓")).toBeTruthy();
  });
});
