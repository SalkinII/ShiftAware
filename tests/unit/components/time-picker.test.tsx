/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TimePicker } from "@/components/ui/TimePicker";

describe("TimePicker – European 24-hour time", () => {
  it("defaults to 24-hour display with no AM/PM period", () => {
    render(<TimePicker value="08:00" onChange={() => {}} label="Start Time" />);
    const trigger = screen.getByRole("button", { name: "Start Time" });
    expect(trigger).toHaveTextContent("08:00");
    expect(trigger).not.toHaveTextContent(/AM|PM/);

    fireEvent.click(trigger);
    const hours = screen.getByLabelText("Select hour") as HTMLSelectElement;
    expect(hours.options).toHaveLength(24);
    expect(hours.options[0].textContent).toBe("00");
    expect(screen.queryByLabelText("Select AM or PM")).toBeNull();
  });
});
