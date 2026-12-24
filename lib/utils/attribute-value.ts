/**
 * Parse a value as stored in TeamMemberAttribute.value.
 *
 * Older TIME_CONSTRAINT answers were JSON-stringified twice (the editor emitted a JSON
 * string and the API stringified it again), so unwrap that legacy shape as well.
 */
export function parseStoredAttributeValue(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (typeof parsed === "string") {
    try {
      const nested = JSON.parse(parsed);
      if (
        nested &&
        typeof nested === "object" &&
        !Array.isArray(nested) &&
        ("availabilityWindows" in nested || "dailyBlackouts" in nested)
      ) {
        return nested;
      }
    } catch {
      // not nested JSON
    }
  }
  return parsed;
}

/** Normalize a TIME_CONSTRAINT payload to a single JSON object and drop legacy blackouts. */
export function normalizeTimeConstraintInput(value: unknown): unknown {
  let current: unknown = value;
  for (let i = 0; i < 2 && typeof current === "string"; i++) {
    try {
      current = JSON.parse(current);
    } catch {
      return { availabilityWindows: [] };
    }
  }
  if (current && typeof current === "object" && !Array.isArray(current)) {
    const windows = (current as { availabilityWindows?: unknown }).availabilityWindows;
    return { availabilityWindows: Array.isArray(windows) ? windows : [] };
  }
  return current;
}
