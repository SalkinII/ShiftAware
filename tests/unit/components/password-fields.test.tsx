/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PasswordSetting } from "@/components/ui/PasswordSetting";
import { FestivalForm } from "@/app/admin/setup/components/FestivalForm";
import { EnvironmentSettings } from "@/app/admin/setup/components/EnvironmentSettings";

const auth = vi.hoisted(() => ({
  summary: {
    authenticated: true,
    roles: [] as string[],
    accessibleEnvironmentIds: "all" as string[] | "all",
    festivalAdminIds: [] as string[],
    tradeAdminIds: [] as string[],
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
  auth.summary.tradeAdminIds = [];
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

  it("shows for the festival admin of that festival", async () => {
    auth.summary.roles = ["festivalAdmin"];
    auth.summary.festivalAdminIds = ["fest-1"];

    render(<FestivalForm selectedFestivalId="fest-1" onSelect={vi.fn()} />);

    expect(await screen.findByLabelText("Festival admin password")).toBeTruthy();
  });

  it("is hidden from a festival admin of another festival", async () => {
    auth.summary.roles = ["festivalAdmin"];
    auth.summary.festivalAdminIds = ["fest-other"];

    render(<FestivalForm selectedFestivalId="fest-1" onSelect={vi.fn()} />);

    expect(await screen.findByLabelText("Festival name")).toBeTruthy();
    expect(screen.queryByLabelText("Festival admin password")).toBeNull();
  });
});

describe("trade password fields", () => {
  it("show for a festival admin of the trade's festival", () => {
    auth.summary.roles = ["festivalAdmin"];
    auth.summary.festivalAdminIds = ["fest-1"];

    render(<EnvironmentSettings festival={festival} mode="edit" onDone={vi.fn()} />);

    expect(screen.getByLabelText("Trade admin password")).toBeTruthy();
    expect(screen.getByLabelText("Member password")).toBeTruthy();
  });

  it("show for the trade admin of that trade", () => {
    auth.summary.roles = ["envAdmin"];
    auth.summary.tradeAdminIds = ["env-bar"];

    render(<EnvironmentSettings festival={festival} mode="edit" onDone={vi.fn()} />);

    expect(screen.getByLabelText("Trade admin password")).toBeTruthy();
    expect(screen.getByLabelText("Member password")).toBeTruthy();
  });

  it("are hidden from a trade admin of another trade", () => {
    auth.summary.roles = ["envAdmin"];
    auth.summary.tradeAdminIds = ["env-other"];

    render(<EnvironmentSettings festival={festival} mode="edit" onDone={vi.fn()} />);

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

describe("password fields after a save", () => {
  function mockFestivalFetch(adminPasswordSet: boolean) {
    const fest = { ...festival, adminPasswordSet };
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? new Response(JSON.stringify({ data: fest }), { status: 200 })
        : new Response(JSON.stringify({ data: [fest] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  function putBodies(fetchMock: ReturnType<typeof mockFestivalFetch>) {
    return fetchMock.mock.calls
      .filter(([, init]) => init?.method === "PUT")
      .map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
  }

  it("festival replace: returns to Set and the next save sends no password", async () => {
    auth.summary.roles = ["global"];
    const fetchMock = mockFestivalFetch(true);
    render(<FestivalForm selectedFestivalId="fest-1" onSelect={vi.fn()} />);

    await screen.findByText("Set ✓");
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    fireEvent.change(screen.getByLabelText("Festival admin password"), { target: { value: "new-secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Save festival" }));

    await waitFor(() => expect(putBodies(fetchMock)).toHaveLength(1));
    expect(putBodies(fetchMock)[0].adminPassword).toBe("new-secret");
    await waitFor(() => expect(screen.getByText("Set ✓")).toBeTruthy());
    expect(screen.queryByLabelText("Festival admin password")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save festival" }));
    await waitFor(() => expect(putBodies(fetchMock)).toHaveLength(2));
    expect(putBodies(fetchMock)[1]).not.toHaveProperty("adminPassword");
  });

  it("festival first-time set: the next save sends no password", async () => {
    auth.summary.roles = ["global"];
    const fetchMock = mockFestivalFetch(false);
    render(<FestivalForm selectedFestivalId="fest-1" onSelect={vi.fn()} />);

    const input = (await screen.findByLabelText("Festival admin password")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "first-secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Save festival" }));

    await waitFor(() => expect(putBodies(fetchMock)).toHaveLength(1));
    expect(putBodies(fetchMock)[0].adminPassword).toBe("first-secret");
    await waitFor(() =>
      expect((screen.getByLabelText("Festival admin password") as HTMLInputElement).value).toBe(""),
    );

    fireEvent.click(screen.getByRole("button", { name: "Save festival" }));
    await waitFor(() => expect(putBodies(fetchMock)).toHaveLength(2));
    expect(putBodies(fetchMock)[1]).not.toHaveProperty("adminPassword");
  });

  it("trade replace: returns to Set after the save", async () => {
    auth.summary.roles = ["global"];
    ctx.environments = [{ ...bar, adminPasswordSet: true, memberPasswordSet: true }];
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { id: "env-bar" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<EnvironmentSettings festival={festival} mode="edit" onDone={vi.fn()} />);

    fireEvent.click(screen.getAllByRole("button", { name: "Reset" })[0]);
    fireEvent.change(screen.getByLabelText("Trade admin password"), { target: { value: "new-secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Update Environment" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.adminPassword).toBe("new-secret");
    await waitFor(() => expect(screen.queryByLabelText("Trade admin password")).toBeNull());
    expect(screen.getAllByText("Set ✓")).toHaveLength(2);
  });
});
