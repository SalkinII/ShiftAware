import { formatDate, formatTime } from "@/lib/utils/date-format";
import { getShiftLabel } from "@/lib/domain/shift-label";

export interface ShiftDisplayInfo {
  templateName: string;
  color: string;
  timeRange: string;
  date: string;
  capacity: number;
  assignedCount: number;
  desirabilityScore: number;
  members: { alias: string; avatarId?: string }[];
}

/**
 * Extract display info from a shift object for consistent rendering across list view,
 * canvas sidebar, and create-shift panel.
 */
export function getShiftDisplayInfo(
  shift: {
    template?: { name?: string; color?: string } | null;
    startTime?: string | Date;
    endTime?: string | Date;
    capacity?: number;
    desirabilityScore?: number;
    assignments?: Array<{ teamMember?: { alias?: string; avatarId?: string } }>;
    _count?: { assignments?: number };
  } | null,
): ShiftDisplayInfo {
  if (!shift) {
    return {
      templateName: "Shift",
      color: "#6b7280",
      timeRange: "—",
      date: "—",
      capacity: 0,
      assignedCount: 0,
      desirabilityScore: 3,
      members: [],
    };
  }

  const templateName = getShiftLabel({
    template: shift.template?.name ? { name: shift.template.name } : null,
  });
  const color = shift.template?.color ?? "#6b7280";
  const start = shift.startTime ? new Date(shift.startTime) : null;
  const end = shift.endTime ? new Date(shift.endTime) : null;
  const timeRange =
    start && end ? `${formatTime(start)}–${formatTime(end)}` : "—";
  const date = start ? formatDate(start) : "—";
  const capacity = shift.capacity ?? 0;
  const assignments = shift.assignments ?? [];
  const assignedCount = assignments.length ?? shift._count?.assignments ?? 0;
  const members = assignments
    .map((a) => ({
      alias: a.teamMember?.alias ?? "?",
      avatarId: a.teamMember?.avatarId,
    }))
    .filter((m) => m.alias);

  return {
    templateName,
    color,
    timeRange,
    date,
    capacity,
    assignedCount,
    desirabilityScore: shift.desirabilityScore ?? 3,
    members,
  };
}
