/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DistributionControlCenter } from "../DistributionControlCenter";

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ error: vi.fn(), success: vi.fn() }),
}));
vi.mock("../DistributionHeatmap", () => ({
  DistributionHeatmap: () => null,
}));
vi.mock("../AnalysisTable", () => ({
  AnalysisTable: () => null,
}));

describe("DistributionControlCenter – no direct run", () => {
  it("offers no run-and-commit button or confirm dialog, only preview first", () => {
    render(
      <DistributionControlCenter environmentId="evt-1" eventStatus="ASSIGNING" eventName="Test Event" />,
    );

    expect(screen.queryByRole("button", { name: "Run Algorithm" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Preview all" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Commit preview" })).toBeNull();
  });
});
