import { format } from "date-fns";
import { enGB } from "date-fns/locale";

type DateInput = Date | string;

const toDate = (d: DateInput): Date => (d instanceof Date ? d : new Date(d));

/** e.g. "Sun 21 Jun" */
export function formatDay(d: DateInput): string {
  return format(toDate(d), "EEE d MMM", { locale: enGB });
}

/** 24-hour time, e.g. "07:45" */
export function formatTime(d: DateInput): string {
  return format(toDate(d), "HH:mm", { locale: enGB });
}

/** e.g. "Sun 21 Jun 07:45–13:45" (end time only, no end day) */
export function formatRange(start: DateInput, end: DateInput): string {
  return `${formatDay(start)} ${formatTime(start)}–${formatTime(end)}`;
}

/** Day of month, e.g. "26" */
export function formatDayOfMonth(d: DateInput): string {
  return format(toDate(d), "d", { locale: enGB });
}

/** Short month name, e.g. "Jun" */
export function formatMonth(d: DateInput): string {
  return format(toDate(d), "MMM", { locale: enGB });
}

/** 24-hour timestamp, e.g. "2026-06-21 07:45" */
export function formatTimestamp(d: DateInput): string {
  return format(toDate(d), "yyyy-MM-dd HH:mm", { locale: enGB });
}

/** Date range with the year on each side, e.g. "26 Jun 2026 – 29 Jun 2026" */
export function formatRangeWithYear(start: DateInput, end: DateInput): string {
  const fmt = (d: DateInput) => format(toDate(d), "d MMM yyyy", { locale: enGB });
  return `${fmt(start)} – ${fmt(end)}`;
}
