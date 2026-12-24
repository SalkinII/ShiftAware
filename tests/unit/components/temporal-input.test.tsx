/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TemporalInput, formatTemporalDisplay } from "@/components/ui/TemporalInput";
import { Input } from "@/components/ui/Input";

describe("TemporalInput – European display", () => {
  it("formats stored ISO values day-first with 24-hour time", () => {
    expect(formatTemporalDisplay("date", "2026-06-20")).toBe("20.06.2026");
    expect(formatTemporalDisplay("datetime-local", "2026-06-20T19:30")).toBe("20.06.2026 19:30");
    expect(formatTemporalDisplay("time", "08:00")).toBe("08:00");
    expect(formatTemporalDisplay("date", "")).toBe("");
  });

  it("shows the European text while keeping the native ISO value and change handler", () => {
    const onChange = vi.fn();
    const { container } = render(
      <input
        aria-label="Native date"
        type="date"
        value="2026-06-20"
        onChange={() => {}}
      />,
    );
    expect(container.querySelector("input")?.value).toBe("2026-06-20");

    const { container: temporalContainer } = render(
      <TemporalInput type="date" value="2026-06-20" onChange={onChange} aria-label="Date" />,
    );
    expect(screen.getByText("20.06.2026")).toBeTruthy();
    const input = temporalContainer.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("2026-06-20");
    fireEvent.change(input, { target: { value: "2026-06-21" } });
    expect(onChange).toHaveBeenCalled();
  });

  it("keeps Input labels wired to the underlying date control", () => {
    render(<Input label="Start date" type="date" value="2026-06-20" onChange={() => {}} />);
    expect((screen.getByLabelText("Start date") as HTMLInputElement).value).toBe("2026-06-20");
    expect(screen.getByText("20.06.2026")).toBeTruthy();
  });
});
