/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// Capture props passed to the Distribution Control Center
let lastControlCenterProps: {
  environmentId?: string;
  eventStatus?: string;
  eventName?: string;
} = {};

vi.mock("@/lib/contexts/EnvironmentContext", () => ({
  useEnvironmentContext: () => ({
    selectedEnvironmentId: "event-1",
    selectedEnvironment: { id: "event-1", name: "Test Event", status: "ASSIGNMENT" },
  }),
}));

vi.mock(
  "../components/distribution/DistributionControlCenter",
  () => ({
    DistributionControlCenter: ({
      environmentId,
      eventStatus,
      eventName,
    }: {
      environmentId?: string;
      eventStatus?: string;
      eventName?: string;
    }) => {
      lastControlCenterProps = { environmentId, eventStatus, eventName };
      return <div data-testid="distribution-control-center">Control Center</div>;
    },
  }),
);

vi.mock("@/components/ui/Card", () => ({
  Card: ({ children, className }: any) => <div className={className}>{children}</div>,
}));

// The real settings tab: this file asserts what it no longer offers
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

vi.mock("../components/MemberListByEvent", () => ({
  MemberListByEvent: () => <div>Member List</div>,
}));

vi.mock("../components/MemberManagement", () => ({
  MemberManagement: () => <div data-testid="member-management">Member Management</div>,
}));

import TeamPage from "../page";

describe("TeamPage – heatmap tab", () => {
  beforeEach(() => {
    lastControlCenterProps = {};
  });

  it("renders the Availability Heatmap tab button", () => {
    render(<TeamPage />);
    expect(screen.getByText("Availability Heatmap")).toBeInTheDocument();
  });

  it("shows DistributionControlCenter when heatmap tab is clicked", () => {
    render(<TeamPage />);
    fireEvent.click(screen.getByText("Availability Heatmap"));
    expect(screen.getByTestId("distribution-control-center")).toBeInTheDocument();
  });
});

describe("TeamPage – control center receives event context", () => {
  beforeEach(() => {
    lastControlCenterProps = {};
  });

  it("passes selectedEnvironmentId, selectedEnvironment.status, and selectedEnvironment.name to DistributionControlCenter", () => {
    render(<TeamPage />);
    fireEvent.click(screen.getByText("Availability Heatmap"));
    expect(lastControlCenterProps).toEqual({
      environmentId: "event-1",
      eventStatus: "ASSIGNMENT",
      eventName: "Test Event",
    });
  });
});

describe("TeamPage – settings tab", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })),
    );
  });

  it("only edits settings: Save Configuration yes, Preview and Run no", async () => {
    render(<TeamPage />);
    fireEvent.click(screen.getByText("Allocation & Distribution"));
    expect(
      await screen.findByRole("button", { name: "Save Configuration" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Preview Assignment/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Run Assignment/ })).toBeNull();
  });
});

describe("TeamPage – Member Directory tab", () => {
  it("renders the Member Directory tab button", () => {
    render(<TeamPage />);
    expect(screen.getByText("Member Directory")).toBeInTheDocument();
  });

  it("shows MemberManagement when Member Directory tab is clicked", () => {
    render(<TeamPage />);
    fireEvent.click(screen.getByText("Member Directory"));
    expect(screen.getByTestId("member-management")).toBeInTheDocument();
  });

  it("renames the event-scoped tab to Trade Members", () => {
    render(<TeamPage />);
    expect(screen.getByText("Trade Members")).toBeInTheDocument();
    expect(screen.queryByText("Team Members")).not.toBeInTheDocument();
  });
});
