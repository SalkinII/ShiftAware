/**
 * @vitest-environment jsdom
 */
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { EmojiPicker } from "../EmojiPicker";

function openPicker() {
  fireEvent.click(screen.getByRole("button", { name: /select avatar/i }));
  const panel = screen.getByPlaceholderText("Search animals...").closest(
    "div.bg-white",
  ) as HTMLElement;
  return panel;
}

describe("EmojiPicker", () => {
  it("renders the open panel in normal flow (not absolutely positioned)", () => {
    render(<EmojiPicker value="" onChange={vi.fn()} />);
    const panel = openPicker();
    expect(panel).toBeTruthy();
    expect(panel.classList.contains("absolute")).toBe(false);
    expect(panel.className).toMatch(/\bw-full\b/);
  });

  it("closes the panel and calls onChange when an emoji is chosen", () => {
    const onChange = vi.fn();
    render(<EmojiPicker value="" onChange={onChange} />);
    openPicker();

    const choice = screen
      .getAllByRole("button")
      .find((b) => !b.hasAttribute("disabled") && b.title && !/Reserved/.test(b.title) && b.textContent && /\p{Extended_Pictographic}/u.test(b.textContent) && b.className.includes("text-2xl"));
    expect(choice).toBeTruthy();
    fireEvent.click(choice!);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(choice!.textContent);
    expect(screen.queryByPlaceholderText("Search animals...")).toBeNull();
  });
});
