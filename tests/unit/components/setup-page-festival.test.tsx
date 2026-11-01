/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SetupPage from "@/app/admin/setup/page";

const ctx = vi.hoisted(() => ({
  selectedEnvironment: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/contexts/EnvironmentContext", () => ({
  useEnvironmentContext: () => ({
    selectedEnvironmentId: ctx.selectedEnvironment?.id ?? null,
    selectedEnvironment: ctx.selectedEnvironment,
    environments: ctx.selectedEnvironment ? [ctx.selectedEnvironment] : [],
    loading: false,
    refreshEnvironments: vi.fn(),
    setSelectedEnvironmentId: vi.fn(),
  }),
}));
vi.mock("@/app/admin/setup/components/FestivalForm", () => ({
  FestivalForm: ({ onSelect }: { onSelect: (id: string) => void }) => (
    <button onClick={() => onSelect("fest-1")}>Pick fest-1</button>
  ),
}));
vi.mock("@/app/admin/setup/components/EnvironmentSettings", () => ({
  EnvironmentSettings: ({ festivalId }: { festivalId: string }) => (
    <div data-testid="environment-settings" data-festival={festivalId} />
  ),
}));
vi.mock("@/app/admin/setup/components/TemplateManager", () => ({
  TemplateManager: () => null,
}));
vi.mock("@/app/admin/setup/components/AttributeDefinitions", () => ({
  AttributeDefinitions: () => null,
}));

const stage = {
  id: "env-stage",
  name: "Stage",
  festivalId: "fest-2",
  status: "PLANNING",
  startDate: "2026-07-01T00:00:00.000Z",
  endDate: "2026-07-03T00:00:00.000Z",
};

describe("SetupPage festival selection", () => {
  beforeEach(() => {
    ctx.selectedEnvironment = null;
  });

  it("follows the festival of the environment selected in the header", () => {
    ctx.selectedEnvironment = stage;

    render(<SetupPage />);

    expect(screen.getByTestId("environment-settings").getAttribute("data-festival")).toBe("fest-2");
  });

  it("lets the festival dropdown pick another festival", () => {
    ctx.selectedEnvironment = stage;
    render(<SetupPage />);

    fireEvent.click(screen.getByRole("button", { name: "Pick fest-1" }));

    expect(screen.getByTestId("environment-settings").getAttribute("data-festival")).toBe("fest-1");
  });
});
