/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import { ProfileDetailCard } from "@/components/features/Identity/ProfileDetailCard";
import { ToastProvider } from "@/components/ui/Toast";

const member = {
  alias: "Wolf",
  avatarId: "🐺",
  capabilities: ["TEAM_MEMBER"],
};

function renderWithToast(ui: React.ReactElement) {
  return render(<ToastProvider>{ui}</ToastProvider>);
}

describe("ProfileDetailCard", () => {
  it("renders alias and avatar", () => {
    renderWithToast(<ProfileDetailCard member={member} onClose={() => {}} />);
    expect(screen.getByText("Wolf")).toBeTruthy();
    expect(screen.getByText("🐺")).toBeTruthy();
  });

  it("calls onClose when backdrop is clicked", () => {
    const onClose = vi.fn();
    renderWithToast(<ProfileDetailCard member={member} onClose={onClose} />);
    fireEvent.click(screen.getByTestId("profile-card-backdrop"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("calls onClose on Escape key", () => {
    const onClose = vi.fn();
    renderWithToast(<ProfileDetailCard member={member} onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("renders nothing when member is null", () => {
    const { container } = renderWithToast(
      <ProfileDetailCard member={null} onClose={() => {}} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders minimal member (alias and avatar only)", () => {
    renderWithToast(
      <ProfileDetailCard
        member={{ alias: "Fox", avatarId: "🦊" }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("Fox")).toBeTruthy();
    expect(screen.getByText("🦊")).toBeTruthy();
  });

  it("renders member attributes returned with nested definition metadata", () => {
    renderWithToast(
      <ProfileDetailCard
        member={{
          alias: "Bear",
          avatarId: "🐻",
          attributes: [
            { definition: { name: "can_drive" }, value: "\"yes\"" },
            { definition: { name: "gender" }, value: "[\"FINTA\",\"M\"]" },
          ],
        }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("Can Drive")).toBeTruthy();
    expect(screen.getByText("yes")).toBeTruthy();
    expect(screen.getByText("Gender")).toBeTruthy();
    expect(screen.getByText("FINTA, M")).toBeTruthy();
  });

  it("does not crash on an attribute with no name", () => {
    renderWithToast(
      <ProfileDetailCard
        member={{ alias: "Otter", attributes: [{ value: "x" }] }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("Attribute")).toBeTruthy();
    expect(screen.getByText("x")).toBeTruthy();
  });
});
