import { describe, it, expect } from "vitest";
import { createRandom, newSeed } from "@/lib/algorithm/random";

function take(random: () => number, n: number): number[] {
  return Array.from({ length: n }, () => random());
}

describe("createRandom", () => {
  it("yields the same sequence for the same seed", () => {
    expect(take(createRandom(42), 5)).toEqual(take(createRandom(42), 5));
  });

  it("yields different sequences for different seeds", () => {
    expect(take(createRandom(42), 5)).not.toEqual(take(createRandom(43), 5));
  });

  it("yields values in [0, 1)", () => {
    for (const v of take(createRandom(1), 1000)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("newSeed", () => {
  it("returns an unsigned 32-bit integer", () => {
    const seed = newSeed();
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(0xffffffff);
  });
});
