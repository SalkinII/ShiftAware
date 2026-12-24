/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import IdentityPage from "@/app/(routes)/app/identity/page";

// The identity page lists and creates profiles in one trade: the trade the session chose, else the first it reaches.
const ctx = vi.hoisted(() => ({
  selectedEnvironmentId: null as string | null,
  accessibleEnvironmentIds: [] as string[] | "all",
  memberListProps: null as null | { environmentId: string | null },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/contexts/EnvironmentContext", () => ({
  useEnvironmentContext: () => ({
    selectedEnvironmentId: ctx.selectedEnvironmentId,
    setSelectedEnvironmentId: vi.fn(),
  }),
}));
vi.mock("@/lib/auth-client", () => ({
  useAuthSummary: () => ({
    authenticated: true,
    roles: [],
    accessibleEnvironmentIds: ctx.accessibleEnvironmentIds,
    festivalAdminIds: [],
    isAdmin: false,
    loading: false,
  }),
}));
vi.mock("@/app/(routes)/app/identity/components/MemberList", () => ({
  MemberList: (props: { environmentId: string | null }) => {
    ctx.memberListProps = props;
    return null;
  },
}));
vi.mock("@/app/(routes)/app/identity/components/CreateProfileForm", () => ({ CreateProfileForm: () => null }));
vi.mock("@/app/(routes)/app/identity/components/EnvironmentSelectionStep", () => ({
  EnvironmentSelectionStep: () => null,
}));
vi.mock("@/components/features/Identity/AttributePromptModal", () => ({ AttributePromptModal: () => null }));

describe("IdentityPage trade", () => {
  it("lists profiles in the trade the global admin chose", () => {
    ctx.selectedEnvironmentId = "env-bar";
    ctx.accessibleEnvironmentIds = "all";
    render(<IdentityPage />);

    expect(ctx.memberListProps?.environmentId).toBe("env-bar");
  });

  it("lists profiles in the first trade a member reaches when none is chosen", () => {
    ctx.selectedEnvironmentId = null;
    ctx.accessibleEnvironmentIds = ["env-bar", "env-stage"];
    render(<IdentityPage />);

    expect(ctx.memberListProps?.environmentId).toBe("env-bar");
  });
});
