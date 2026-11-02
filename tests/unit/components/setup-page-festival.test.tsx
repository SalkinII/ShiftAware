/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SetupPage from "@/app/admin/setup/page";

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

const auth = vi.hoisted(() => ({
  summary: {
    authenticated: true,
    roles: [] as string[],
    accessibleEnvironmentIds: "all" as string[] | "all",
    festivalAdminIds: [] as string[],
    tradeAdminIds: [] as string[],
    isAdmin: true,
    loading: false,
  },
}));
vi.mock("@/lib/auth-client", () => ({ useAuthSummary: () => auth.summary }));
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/ui/ConfirmDialog", () => ({ ConfirmDialog: () => null }));
vi.mock("@/app/admin/setup/components/TemplateManager", () => ({
  TemplateManager: ({ festivalId }: { festivalId?: string | null }) => (
    <div data-testid="template-manager" data-festival={festivalId ?? ""} />
  ),
}));
vi.mock("@/app/admin/setup/components/AttributeDefinitions", () => ({
  AttributeDefinitions: ({ festivalId }: { festivalId?: string | null }) => (
    <div data-testid="attribute-definitions" data-festival={festivalId ?? ""} />
  ),
}));

const starlight = {
  id: "fest-1",
  name: "Starlight",
  startDate: "2026-06-20T00:00:00.000Z",
  endDate: "2026-06-24T00:00:00.000Z",
};
const moonrise = {
  id: "fest-2",
  name: "Moonrise",
  startDate: "2026-07-01T00:00:00.000Z",
  endDate: "2026-07-05T00:00:00.000Z",
};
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
  status: "PLANNING",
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

function fetchMock() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/festivals" && !init?.method) {
      return new Response(JSON.stringify({ data: [starlight, moonrise] }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: {} }), { status: 200 });
  });
}

function asGlobalAdmin() {
  auth.summary.roles = ["global"];
  auth.summary.festivalAdminIds = [];
  auth.summary.tradeAdminIds = [];
}

describe("SetupPage festival and trades", () => {
  beforeEach(() => {
    ctx.selectedEnvironmentId = null;
    ctx.environments = [bar, gate, stage];
    ctx.setSelectedEnvironmentId = vi.fn((id: string | null) => {
      ctx.selectedEnvironmentId = id;
    });
    asGlobalAdmin();
    vi.stubGlobal("fetch", fetchMock());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("names the first tab Festival and trades", async () => {
    render(<SetupPage />);

    expect(screen.getByRole("button", { name: /Festival and trades/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Event Settings/ })).toBeNull();
  });

  it("follows the festival of the trade selected in the header", async () => {
    ctx.selectedEnvironmentId = "env-stage";

    render(<SetupPage />);

    expect(((await screen.findByLabelText("Festival name")) as HTMLInputElement).value).toBe("Moonrise");
    expect((screen.getByLabelText(/Environment Name/) as HTMLInputElement).value).toBe("Stage");
  });

  it("selecting a trade in the list selects it in the header context", async () => {
    render(<SetupPage />);
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "fest-1" } });

    fireEvent.click(await screen.findByRole("button", { name: /Gate/ }));

    expect(ctx.setSelectedEnvironmentId).toHaveBeenCalledWith("env-gate");
  });

  it("a header switch to a trade of another festival moves the festival bar and shows that trade's values", async () => {
    ctx.selectedEnvironmentId = "env-bar";
    const { rerender } = render(<SetupPage />);
    expect(((await screen.findByLabelText("Festival name")) as HTMLInputElement).value).toBe("Starlight");
    expect((screen.getByLabelText(/Environment Name/) as HTMLInputElement).value).toBe("Bar");

    ctx.selectedEnvironmentId = "env-stage";
    rerender(<SetupPage />);

    await waitFor(() =>
      expect((screen.getByLabelText("Festival name") as HTMLInputElement).value).toBe("Moonrise"),
    );
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("fest-2");
    expect((screen.getByLabelText(/Environment Name/) as HTMLInputElement).value).toBe("Stage");
    expect(screen.queryByDisplayValue("Bar")).toBeNull();
    expect(screen.queryByDisplayValue("Starlight")).toBeNull();
    expect(screen.getByRole("button", { name: /Stage/ }).getAttribute("aria-current")).toBe("true");
  });

  it("the festival picker clears a trade of another festival", async () => {
    ctx.selectedEnvironmentId = "env-stage";
    const { rerender } = render(<SetupPage />);
    await screen.findByLabelText("Festival name");

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "fest-1" } });
    expect(ctx.setSelectedEnvironmentId).toHaveBeenCalledWith(null);
    rerender(<SetupPage />);

    await waitFor(() =>
      expect((screen.getByLabelText("Festival name") as HTMLInputElement).value).toBe("Starlight"),
    );
    expect(screen.queryByLabelText(/Environment Name/)).toBeNull();
  });

  it("with no trade selected there is no editable form", async () => {
    render(<SetupPage />);
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "fest-1" } });

    expect(await screen.findByRole("button", { name: /Gate/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Update/ })).toBeNull();
    expect(screen.queryByLabelText(/Environment Name/)).toBeNull();
    expect(screen.queryByText(/Select an environment from the header/)).toBeNull();
  });

  it("a new trade starts with the festival's dates", async () => {
    render(<SetupPage />);
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "fest-1" } });

    fireEvent.click(await screen.findByRole("button", { name: "+ New trade" }));

    expect((screen.getByLabelText(/Environment Name/) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/Start Date/) as HTMLInputElement).value).toBe("2026-06-20");
    expect((screen.getByLabelText(/End Date/) as HTMLInputElement).value).toBe("2026-06-24");
  });

  it("a festival admin sees their festival without New festival", async () => {
    auth.summary.roles = ["festivalAdmin"];
    auth.summary.festivalAdminIds = ["fest-1"];
    ctx.selectedEnvironmentId = "env-bar";

    render(<SetupPage />);

    expect(((await screen.findByLabelText("Festival name")) as HTMLInputElement).value).toBe("Starlight");
    expect(screen.queryByRole("button", { name: "+ New festival" })).toBeNull();
    expect(screen.getByRole("button", { name: "+ New trade" })).toBeTruthy();
    expect(screen.getByLabelText("Festival admin password")).toBeTruthy();
    expect(screen.getByLabelText("Trade admin password")).toBeTruthy();
  });

  it("a trade admin sees only their trade's editor", async () => {
    auth.summary.roles = ["envAdmin"];
    auth.summary.tradeAdminIds = ["env-bar"];
    ctx.selectedEnvironmentId = "env-bar";

    render(<SetupPage />);

    expect((screen.getByLabelText(/Environment Name/) as HTMLInputElement).value).toBe("Bar");
    expect(screen.getByLabelText("Trade admin password")).toBeTruthy();
    expect(screen.getByLabelText("Member password")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByLabelText("Festival name")).toBeNull();
    expect(screen.queryByRole("button", { name: "+ New trade" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Gate/ })).toBeNull();
  });

  it("a trade admin with no trade selected sees no empty form", () => {
    auth.summary.roles = ["envAdmin"];
    auth.summary.tradeAdminIds = ["env-bar"];

    render(<SetupPage />);

    expect(screen.queryByLabelText(/Environment Name/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Update|Create/ })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("the template and attribute tabs follow the selected festival", async () => {
    ctx.selectedEnvironmentId = "env-stage";
    render(<SetupPage />);

    fireEvent.click(screen.getByRole("button", { name: /Shift Templates/ }));
    expect(screen.getByTestId("template-manager").getAttribute("data-festival")).toBe("fest-2");

    fireEvent.click(screen.getByRole("button", { name: /Team Attributes/ }));
    expect(screen.getByTestId("attribute-definitions").getAttribute("data-festival")).toBe("fest-2");
  });
});
