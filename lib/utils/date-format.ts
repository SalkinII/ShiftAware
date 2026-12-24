import { format } from "date-fns";
import { enGB } from "date-fns/locale";

type DateInput = Date | string;

const toDate = (d: DateInput): Date => (d instanceof Date ? d : new Date(d));
const fmt = (d: DateInput, pattern: string): string =>
  format(toDate(d), pattern, { locale: enGB });

/** e.g. "Sun 21 Jun" */
export function formatDay(d: DateInput): string {
  return fmt(d, "EEE d MMM");
}

/** 24-hour time, e.g. "07:45" */
export function formatTime(d: DateInput): string {
  return fmt(d, "HH:mm");
}

/** 24-hour time with seconds, e.g. "07:45:09" */
export function formatTimeSeconds(d: DateInput): string {
  return fmt(d, "HH:mm:ss");
}

/** 24-hour time with weekday, e.g. "Sun 07:45" */
export function formatWeekdayTime(d: DateInput): string {
  return fmt(d, "EEE HH:mm");
}

/** e.g. "Sun 21 Jun 07:45–13:45" (end time only, no end day) */
export function formatRange(start: DateInput, end: DateInput): string {
  return `${formatDay(start)} ${formatTime(start)}–${formatTime(end)}`;
}

/** Full date, day-first, e.g. "21 Jun 2026" */
export function formatDate(d: DateInput): string {
  return fmt(d, "d MMM yyyy");
}

/** Day-first numeric date, e.g. "21.06.2026" */
export function formatNumericDate(d: DateInput): string {
  return fmt(d, "dd.MM.yyyy");
}

/** Day and short month, e.g. "21 Jun" */
export function formatDayMonth(d: DateInput): string {
  return fmt(d, "d MMM");
}

/** Long weekday and day-first date, e.g. "Sunday, 21 Jun" */
export function formatLongDay(d: DateInput): string {
  return fmt(d, "EEEE, d MMM");
}

/** Long day-first date with full month, e.g. "Sunday, 21 June 2026" */
export function formatLongDate(d: DateInput): string {
  return fmt(d, "EEEE, d MMMM yyyy");
}

/** Short day-first date with weekday and 24-hour time, e.g. "Sun 21.06 07:45" */
export function formatShortDateTime(d: DateInput): string {
  return fmt(d, "EEE dd.MM HH:mm");
}

/** Weekday and day-first numeric date, e.g. "Sun, 21.06.2026" */
export function formatWeekdayDate(d: DateInput): string {
  return fmt(d, "EEE, dd.MM.yyyy");
}

/** Weekday, day-first numeric date and 24-hour time, e.g. "Sun, 21.06.2026 07:45" */
export function formatWeekdayDateTime(d: DateInput): string {
  return fmt(d, "EEE, dd.MM.yyyy HH:mm");
}

/** Day of month, e.g. "26" */
export function formatDayOfMonth(d: DateInput): string {
  return fmt(d, "d");
}

/** Short month name, e.g. "Jun" */
export function formatMonth(d: DateInput): string {
  return fmt(d, "MMM");
}

/** Day-first, 24-hour timestamp, e.g. "21.06.2026 07:45" */
export function formatTimestamp(d: DateInput): string {
  return fmt(d, "dd.MM.yyyy HH:mm");
}

/** Day-first, 24-hour timestamp with seconds, e.g. "21.06.2026 07:45:09" */
export function formatTimestampSeconds(d: DateInput): string {
  return fmt(d, "dd.MM.yyyy HH:mm:ss");
}

/** Date range with the year on each side, e.g. "26 Jun 2026 – 29 Jun 2026" */
export function formatRangeWithYear(start: DateInput, end: DateInput): string {
  const one = (d: DateInput) => fmt(d, "d MMM yyyy");
  return `${one(start)} – ${one(end)}`;
}
