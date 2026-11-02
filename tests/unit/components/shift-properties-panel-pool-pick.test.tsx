/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi } from "vitest";

const toast = {
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
};
vi.mock("@/components/ui/Toast", () => ({ useToast: () => toast }));
vi.mock("@/components/features/Team/PoolSearch", () => ({
  PoolSearch: ({ onPick }: any) => (
    <button onClick={() => onPick({ id: "m9", alias: "Fox" })}>pick</button>
  ),
}));

import { ShiftPropertiesPanel } from "@/components/features/LaneCalendar/sidebar/ShiftPropertiesPanel";

const shift = {
  id: "s1",
  environmentId: "env-1",
  environment: { id: "env-1", name: "Bar" },
  startTime: "2026-07-01T10:00:00.000Z",
  endTime: "2026-07-01T12:00:00.000Z",
  capacity: 3,
  desirabilityScore: 3,
  assignments: [],
};

const ok = (data: any) => ({ ok: true, json: async () => ({ data }) });

function setup(opts: { registered: boolean; check?: "none" | "missing" | "reject" }) {
  const calls: string[] = [];
  global.fetch = vi.fn(async (url: string, init?: any) => {
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url}`);
    if (url === "/api/shifts/s1") return ok(shift);
    if (url.startsWith("/api/members?")) return ok([]);
    if (method === "POST" && url === "/api/assignments")
      return ok({
        assignments: [
          {
            id: "a1",
            shiftId: "s1",
            teamMemberId: "m9",
            role: "TEAM_MEMBER",
            registered: opts.registered,
          },
        ],
      });
    if (url.includes("/missing-attributes")) {
      if (opts.check === "reject") throw new Error("network");
      return ok({ missing: opts.check === "missing" ? [{ id: "q1" }] : [], answers: [] });
    }
    return ok([]);
  }) as any;
  render(
    <ShiftPropertiesPanel
      shiftId="s1"
      eventStatus="ASSIGNING"
      onClose={vi.fn()}
      onUpdated={vi.fn()}
    />,
  );
  return calls;
}

async function pick() {
  fireEvent.click(await screen.findByText("pick"));
}

describe("ShiftPropertiesPanel pool pick", () => {
  beforeEach(() => Object.values(toast).forEach((f) => f.mockClear()));

  it("(a) registered, nothing missing: success toast names the trade", async () => {
    const calls = setup({ registered: true, check: "none" });
    await pick();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Fox added to Bar"));
    expect(toast.warning).not.toHaveBeenCalled();
    expect(calls.findIndex((c) => c.startsWith("POST /api/assignments"))).toBeLessThan(
      calls.findIndex((c) => c.includes("/missing-attributes")),
    );
  });

  it("(b) registered, questions missing: warning suffix, booking posted first", async () => {
    const calls = setup({ registered: true, check: "missing" });
    await pick();
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        "Fox added to Bar (required questions not answered yet)",
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(calls.findIndex((c) => c.startsWith("POST /api/assignments"))).toBeLessThan(
      calls.findIndex((c) => c.includes("/missing-attributes")),
    );
  });

  it("(c) check rejects: success toast, no error toast", async () => {
    const calls = setup({ registered: true, check: "reject" });
    await pick();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Fox added to Bar"));
    expect(calls.some((c) => c.includes("/missing-attributes"))).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("(d) not registered: plain text, no missing-attributes fetch", async () => {
    const calls = setup({ registered: false });
    await pick();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Member assigned"));
    expect(calls.some((c) => c.includes("/missing-attributes"))).toBe(false);
  });
});
