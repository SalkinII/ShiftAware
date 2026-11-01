/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EnvironmentSwitcher } from "@/components/ui/EnvironmentSwitcher";

const bar = {
  id: "env-bar",
  name: "Bar",
  festivalId: "fest-1",
  festivalName: "Summer Fest",
  status: "PLANNING",
  shiftCount: 2,
};
const gate = {
  id: "env-gate",
  name: "Gate",
  festivalId: "fest-1",
  festivalName: "Summer Fest",
  status: "PLANNING",
  shiftCount: 0,
};

function renderSwitcher(myEnvironments = [bar, gate]) {
  return render(
    <EnvironmentSwitcher
      activeEnvironment={bar}
      myEnvironments={myEnvironments}
      joinable={[]}
      onSelect={vi.fn()}
      onJoin={vi.fn()}
    />,
  );
}

function openPanel() {
  fireEvent.click(screen.getByRole("button", { name: /Summer Fest › Bar/ }));
}

describe("EnvironmentSwitcher", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("closes on outside mousedown", () => {
    renderSwitcher();
    openPanel();
    expect(screen.getByText("Your Environments")).toBeInTheDocument();

    fireEvent.mouseDown(document.body);

    expect(screen.queryByText("Your Environments")).not.toBeInTheDocument();
  });

  it("stays open on a mousedown inside the panel", () => {
    renderSwitcher();
    openPanel();

    fireEvent.mouseDown(screen.getByRole("button", { name: /Gate/ }));

    expect(screen.getByText("Your Environments")).toBeInTheDocument();
  });

  it("closes on Escape", () => {
    renderSwitcher();
    openPanel();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByText("Your Environments")).not.toBeInTheDocument();
  });

  it("groups two festivals with the same name separately", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const otherFestivalBar = { ...bar, id: "env-bar-2", festivalId: "fest-2" };
    renderSwitcher([bar, gate, otherFestivalBar]);
    openPanel();

    expect(screen.getAllByText("Summer Fest")).toHaveLength(2);
    const duplicateKeyWarnings = consoleError.mock.calls.filter((call) =>
      String(call[0]).includes("same key"),
    );
    expect(duplicateKeyWarnings).toHaveLength(0);
  });
});
