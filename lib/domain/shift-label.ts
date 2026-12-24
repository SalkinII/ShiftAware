/** Label of a shift: its template name, or "Unassigned" when it has no template. */
export function getShiftLabel(shift: {
  template?: { name: string } | null;
}): string {
  return shift.template?.name ?? "Unassigned";
}
