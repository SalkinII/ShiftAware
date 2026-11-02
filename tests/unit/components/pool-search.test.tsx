/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { vi } from "vitest";
import { PoolSearch } from "@/components/features/Team/PoolSearch";

const rows = [
  { id: "m1", alias: "abby" },
  { id: "m2", alias: "abel" },
];

function setup(excludeIds: string[] = [], onPick = vi.fn()) {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data: rows }),
  }) as any;
  render(
    <PoolSearch environmentId="env-1" excludeIds={excludeIds} onPick={onPick} />,
  );
  return { onPick, input: screen.getByLabelText("Find someone by alias") };
}

async function type(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
}

describe("PoolSearch", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does not fetch for one character", async () => {
    const { input } = setup();
    await type(input, "a");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("fetches pool=ab once after the debounce", async () => {
    const { input } = setup();
    fireEvent.change(input, { target: { value: "ab" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(global.fetch).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const url = (global.fetch as any).mock.calls[0][0] as string;
    expect(url).toContain("environmentId=env-1");
    expect(url).toContain("pool=ab");
  });

  it("hides excluded ids", async () => {
    const { input } = setup(["m1"]);
    await type(input, "ab");
    expect(screen.queryByText("abby")).toBeNull();
    expect(screen.getByText("abel")).toBeTruthy();
  });

  it("calls onPick with id and alias", async () => {
    const { input, onPick } = setup();
    await type(input, "ab");
    fireEvent.click(screen.getByText("abel"));
    expect(onPick).toHaveBeenCalledWith({ id: "m2", alias: "abel" });
  });

  it("shows a message for an empty result", async () => {
    const { input } = setup();
    (global.fetch as any).mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
    await type(input, "zz");
    expect(screen.getByText("No one with that alias")).toBeTruthy();
  });

  it("shows an error, not the empty text, when the search fails", async () => {
    const { input } = setup();
    (global.fetch as any).mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    await type(input, "ab");
    expect(screen.getByText("Search failed. Try again.")).toBeTruthy();
    expect(screen.queryByText("No one with that alias")).toBeNull();
  });
});
