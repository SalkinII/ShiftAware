import { describe, it, expect } from "vitest";
import { DEFAULT_WEIGHTS, resolveAlgorithmWeights, weightsToStore } from "@/lib/algorithm/weights";

describe("resolveAlgorithmWeights", () => {
  it("returns the defaults for missing, null or non-object weights", () => {
    expect(resolveAlgorithmWeights(undefined)).toEqual(DEFAULT_WEIGHTS);
    expect(resolveAlgorithmWeights(null)).toEqual(DEFAULT_WEIGHTS);
    expect(resolveAlgorithmWeights("x")).toEqual(DEFAULT_WEIGHTS);
    expect(resolveAlgorithmWeights([])).toEqual(DEFAULT_WEIGHTS);
  });

  it("treats a stored empty object as no stored weights", () => {
    expect(resolveAlgorithmWeights({})).toEqual({ preferenceMatch: 0.7, workloadFairness: 0.3 });
  });

  it("keeps sent weights and fills a missing or non-finite factor from the defaults", () => {
    expect(
      resolveAlgorithmWeights({ preferenceMatch: 0.9, workloadFairness: 0.1, _uiFairness: 50, _uiPreferences: 30 }),
    ).toEqual({ preferenceMatch: 0.9, workloadFairness: 0.1 });
    expect(resolveAlgorithmWeights({ preferenceMatch: 0.9 })).toEqual({
      preferenceMatch: 0.9,
      workloadFairness: 0.3,
    });
    expect(resolveAlgorithmWeights({ preferenceMatch: Number.NaN, workloadFairness: 0.2 })).toEqual({
      preferenceMatch: 0.7,
      workloadFairness: 0.2,
    });
  });
});

describe("weightsToStore", () => {
  it("stores the defaults when a config save sends no weights or an empty object", () => {
    expect(weightsToStore(undefined)).toEqual({ preferenceMatch: 0.7, workloadFairness: 0.3 });
    expect(weightsToStore({})).toEqual({ preferenceMatch: 0.7, workloadFairness: 0.3 });
  });

  it("keeps the settings page's slider positions and fills the scoring factors", () => {
    expect(
      weightsToStore({ preferenceMatch: 0.9, workloadFairness: 0.1, _uiFairness: 50, _uiPreferences: 70 }),
    ).toEqual({ preferenceMatch: 0.9, workloadFairness: 0.1, _uiFairness: 50, _uiPreferences: 70 });
    expect(weightsToStore({ _uiFairness: 50, _uiPreferences: 70 })).toEqual({
      preferenceMatch: 0.7,
      workloadFairness: 0.3,
      _uiFairness: 50,
      _uiPreferences: 70,
    });
  });
});
