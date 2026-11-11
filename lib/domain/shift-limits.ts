export interface ShiftLimits {
  minShifts: number;
  /** null means unlimited. Callers pass `maxShifts ?? Infinity` to the algorithm. */
  maxShifts: number | null;
  minRestHours: number;
}

const DEFAULT_MIN_SHIFTS = 0;
const DEFAULT_MIN_REST_HOURS = 8;

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * The single place where min shifts, max shifts and min rest hours are read
 * from an environment config. A stored minimum of 0 is kept as 0.
 */
export function resolveShiftLimits(
  config: { minShiftsPerPerson?: number | null; balanceThresholds?: unknown } | null | undefined,
): ShiftLimits {
  const thresholds =
    config?.balanceThresholds !== null &&
    typeof config?.balanceThresholds === "object" &&
    !Array.isArray(config.balanceThresholds)
      ? (config.balanceThresholds as Record<string, unknown>)
      : {};
  return {
    minShifts: finiteNumber(config?.minShiftsPerPerson) ?? DEFAULT_MIN_SHIFTS,
    maxShifts: finiteNumber(thresholds.maxShiftsPerPerson) ?? null,
    minRestHours: finiteNumber(thresholds.minRestHours) ?? DEFAULT_MIN_REST_HOURS,
  };
}
