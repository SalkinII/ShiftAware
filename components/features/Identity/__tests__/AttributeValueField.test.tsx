/**
 * @vitest-environment jsdom
 */
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { AttributeValueField } from "../AttributeValueField";

const timeConstraintAttr = {
  id: "attr-1",
  name: "availability",
  label: "Availability",
  type: "TIME_CONSTRAINT" as const,
  options: [],
  required: false,
};

describe("AttributeValueField — TIME_CONSTRAINT", () => {
  it("adds an availability window row and reports the updated JSON shape", () => {
    const onChange = vi.fn();
    render(<AttributeValueField attr={timeConstraintAttr} value={undefined} onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /add availability window/i }));

    expect(onChange).toHaveBeenCalledWith(
      expect.stringContaining('"availabilityWindows"'),
    );
    const parsed = JSON.parse(onChange.mock.calls[0][0]);
    expect(parsed.availabilityWindows).toHaveLength(1);
    expect(parsed.dailyBlackouts).toBeUndefined();
  });

  it("does not render a daily blackout editor", () => {
    render(<AttributeValueField attr={timeConstraintAttr} value={undefined} onChange={vi.fn()} />);
    expect(screen.queryByText(/daily blackouts/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add blackout/i })).not.toBeInTheDocument();
  });

  it("renders formatted read-only text instead of raw JSON and ignores legacy blackouts", () => {
    const value = JSON.stringify({
      availabilityWindows: [{ arriveAfter: "2026-08-21T18:00:00Z", leaveBefore: "2026-08-22T09:00:00Z" }],
      dailyBlackouts: [{ date: "2026-08-21", startHour: 22, endHour: 6 }],
    });
    render(<AttributeValueField attr={timeConstraintAttr} value={value} readOnly />);

    expect(screen.queryByText(/availabilityWindows/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Blackout/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Available/)).toBeInTheDocument();
  });
});

describe("AttributeValueField — availability window default", () => {
  const tradeWindow = { start: "2026-06-19T10:00:00.000Z", end: "2026-06-22T18:00:00.000Z" };

  it("defaults a new window to the trade's start and end", () => {
    const onChange = vi.fn();
    render(
      <AttributeValueField attr={timeConstraintAttr} value={undefined} onChange={onChange} tradeWindow={tradeWindow} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /add availability window/i }));
    const parsed = JSON.parse(onChange.mock.calls[0][0]);
    expect(parsed.availabilityWindows[0]).toEqual({ arriveAfter: tradeWindow.start, leaveBefore: tradeWindow.end });
  });

  it("defaults both ends to now without a tradeWindow", () => {
    const onChange = vi.fn();
    render(<AttributeValueField attr={timeConstraintAttr} value={undefined} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /add availability window/i }));
    const w = JSON.parse(onChange.mock.calls[0][0]).availabilityWindows[0];
    expect(Math.abs(new Date(w.arriveAfter).getTime() - Date.now())).toBeLessThan(1000);
    expect(Math.abs(new Date(w.leaveBefore).getTime() - Date.now())).toBeLessThan(1000);
  });
});

describe("AttributeValueField — existing types (regression)", () => {
  it("still renders a TEXT field the same as before", () => {
    const onChange = vi.fn();
    const textAttr = { id: "a2", name: "notes", label: "Notes", type: "TEXT" as const, options: [], required: false };
    render(<AttributeValueField attr={textAttr} value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "hello" } });
    expect(onChange).toHaveBeenCalledWith("hello");
  });
});
