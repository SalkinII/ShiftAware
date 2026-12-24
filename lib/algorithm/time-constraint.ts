// Pure function — no Prisma runtime, safe for client-side use.
export interface TimeConstraintValue {
  availabilityWindows: { arriveAfter: string; leaveBefore: string }[];
}

export function evaluateTimeConstraint(
  value: TimeConstraintValue,
  shiftStart: Date,
  shiftEnd: Date,
): { ok: true } | { ok: false; reason: "outside_availability" } {
  const windows = value?.availabilityWindows ?? [];
  if (windows.length > 0) {
    const fits = windows.some(
      (w) => shiftStart >= new Date(w.arriveAfter) && shiftEnd <= new Date(w.leaveBefore),
    );
    if (!fits) return { ok: false, reason: "outside_availability" };
  }

  return { ok: true };
}
