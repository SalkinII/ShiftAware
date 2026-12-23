import type { AlgorithmWeights } from "./types";

export const DEFAULT_WEIGHTS: AlgorithmWeights = {
  preferenceMatch: 0.7,
  workloadFairness: 0.3,
};

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/**
 * The single place where algorithm weights are read from an environment
 * config. A missing, empty or partial stored object falls back to the
 * defaults per factor, so a stored `{}` runs like no stored weights at all.
 */
export function resolveAlgorithmWeights(raw: unknown): AlgorithmWeights {
  const stored = asRecord(raw);
  return {
    preferenceMatch: finiteNumber(stored.preferenceMatch) ?? DEFAULT_WEIGHTS.preferenceMatch,
    workloadFairness: finiteNumber(stored.workloadFairness) ?? DEFAULT_WEIGHTS.workloadFairness,
  };
}

/**
 * The weights object a config save stores: the scoring factors are always
 * present and finite, while any extra keys the client sent (the settings page
 * keeps its slider positions as `_uiFairness` and `_uiPreferences`) are kept.
 */
export function weightsToStore(raw: Record<string, number> | undefined): Record<string, number> {
  return { ...(raw ?? {}), ...resolveAlgorithmWeights(raw) };
}
