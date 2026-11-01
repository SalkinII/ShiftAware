/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemberEnvironmentSwitcher } from "@/components/layout/MemberEnvironmentSwitcher";
import { MemberListByEvent } from "@/app/admin/team/components/MemberListByEvent";

const fixtures = vi.hoisted(() => {
  const dates = { startDate: "2026-07-01T00:00:00.000Z", endDate: "2026-07-03T00:00:00.000Z" };
  return {
    bar: { id: "env-bar", name: "Bar", festivalId: "fest-1", status: "ACTIVE", _count: { shifts: 3 }, ...dates },
    stage: { id: "env-stage", name: "Stage", festivalId: "fest-1", status: "ACTIVE", _count: { shifts: 0 }, ...dates },
  };
});

const ctx = vi.hoisted(() => ({
  pathname: "/app/calendar",
  environments: [] as Array<Record<string, unknown>>,
  registrations: ["env-bar"] as string[],
  grant: null as null | { status: number; body: Record<string, unknown> },
  setSelectedEnvironmentId: vi.fn(),
  refreshEnvironments: vi.fn(async () => {}),
  toast: { success: vi.fn(), error: vi.fn() },
  formProps: null as Record<string, unknown> | null,
}));

vi.mock("next/navigation", () => ({ usePathname: () => ctx.pathname }));
vi.mock("@/lib/hooks/useMemberContext", () => ({
  useMemberContext: () => ({ selectedMemberId: "m1" }),
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ctx.toast }));
vi.mock("@/lib/contexts/EnvironmentContext", () => ({
  useEnvironmentContext: () => ({
    environments: ctx.environments,
    selectedEnvironment: fixtures.bar,
    setSelectedEnvironmentId: ctx.setSelectedEnvironmentId,
    refreshEnvironments: ctx.refreshEnvironments,
  }),
}));
vi.mock("@/app/(routes)/app/identity/components/CreateProfileForm", () => ({
  CreateProfileForm: (props: Record<string, unknown>) => {
    ctx.formProps = props;
    return null;
  },
}));

const json = (body: unknown, ok = true, status = ok ? 200 : 500) => ({ ok, status, json: async () => body });

// Lets the mocked member and festival requests resolve and render
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const memberFetch = vi.fn<(url: string, init?: RequestInit) => Promise<unknown>>(async (url) => {
  if (url === "/api/auth/grants") {
    const grant = ctx.grant!;
    return json(grant.body, grant.status < 300, grant.status);
  }
  if (url === "/api/members/m1") {
    return json({ data: { environmentRegistrations: ctx.registrations.map((id) => ({ environment: { id } })) } });
  }
  if (url === "/api/festivals") return json({ data: [{ id: "fest-1", name: "Starlight" }] });
  if (url.endsWith("/members/m1/missing-attributes")) return json({ data: { missing: [], answers: [] } });
  throw new Error(`unexpected fetch ${url}`);
});

describe("MemberEnvironmentSwitcher – Join another trade by password", () => {
  beforeEach(() => {
    ctx.environments = [fixtures.bar];
    ctx.registrations = ["env-bar"];
    ctx.grant = null;
    ctx.setSelectedEnvironmentId.mockClear();
    ctx.refreshEnvironments.mockClear();
    ctx.toast.error.mockClear();
    global.fetch = memberFetch as unknown as typeof fetch;
  });

  it("Join Another shows a password field and lists no unlocked-only trades", async () => {
    render(<MemberEnvironmentSwitcher />);
    await settle();

    fireEvent.click(screen.getByRole("button", { name: "Starlight › Bar" }));

    expect(screen.getByText("Join another trade")).toBeTruthy();
    expect(screen.getByLabelText("Trade password")).toHaveAttribute("type", "password");
    expect(screen.queryByRole("button", { name: /Stage/ })).toBeNull();
  });

  it("a correct password adds the trade and, when a profile is selected, registers it", async () => {
    ctx.grant = { status: 200, body: { success: true, environmentId: "env-stage" } };
    render(<MemberEnvironmentSwitcher />);
    await settle();

    fireEvent.click(screen.getByRole("button", { name: "Starlight › Bar" }));
    fireEvent.change(screen.getByLabelText("Trade password"), { target: { value: "stage-secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));

    await waitFor(() => expect(ctx.setSelectedEnvironmentId).toHaveBeenCalledWith("env-stage"));
    const grantCall = memberFetch.mock.calls.find(([url]) => url === "/api/auth/grants");
    expect(JSON.parse(grantCall![1]!.body as string)).toEqual({ password: "stage-secret", memberId: "m1" });
    expect(ctx.refreshEnvironments).toHaveBeenCalled();
  });

  it('a wrong password shows "Invalid password"', async () => {
    ctx.grant = { status: 401, body: { error: "Invalid password" } };
    render(<MemberEnvironmentSwitcher />);
    await settle();

    fireEvent.click(screen.getByRole("button", { name: "Starlight › Bar" }));
    fireEvent.change(screen.getByLabelText("Trade password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid password");
    expect(ctx.setSelectedEnvironmentId).not.toHaveBeenCalled();
  });
});

describe("MemberListByEvent – Create New Member", () => {
  beforeEach(() => {
    ctx.formProps = null;
    global.fetch = vi.fn(async () => json({ data: [] })) as unknown as typeof fetch;
  });

  it("Create New Member in the admin list passes the admin's current trade", async () => {
    render(<MemberListByEvent environmentId="env-bar" eventName="Starlight" />);

    fireEvent.click(await screen.findByRole("button", { name: /Create New Member/i }));

    expect(ctx.formProps).toMatchObject({ environmentId: "env-bar" });
    expect(ctx.formProps).not.toHaveProperty("defaultEventId");
  });
});
