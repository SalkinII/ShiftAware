"use client";

import { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type TemporalInputType = "date" | "datetime-local" | "time";

const PLACEHOLDERS: Record<TemporalInputType, string> = {
  date: "DD.MM.YYYY",
  "datetime-local": "DD.MM.YYYY HH:MM",
  time: "HH:MM",
};

/** Formats the ISO value a native temporal input stores for a European display. */
export function formatTemporalDisplay(type: TemporalInputType, value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  if (type === "date") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
  }
  if (type === "datetime-local") {
    const [datePart, timePart = ""] = value.split("T");
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(datePart);
    if (!match) return value;
    const date = `${match[3]}.${match[2]}.${match[1]}`;
    return timePart ? `${date} ${timePart.slice(0, 5)}` : date;
  }
  return value.slice(0, 5);
}

interface TemporalInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  type: TemporalInputType;
  overlayClassName?: string;
}

/**
 * A native date/datetime/time input whose value stays ISO for forms and APIs,
 * but which shows day-first, 24-hour European text at rest. The native control
 * reveals itself on focus so keyboard and picker editing keep working.
 */
export function TemporalInput({
  type,
  value,
  className,
  overlayClassName,
  placeholder,
  ...props
}: TemporalInputProps) {
  const display = formatTemporalDisplay(type, value);

  return (
    <div className="group relative w-full">
      <input
        {...props}
        type={type}
        value={value}
        className={cn(className, "text-transparent focus:text-gray-900")}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 left-4 flex items-center text-sm text-gray-900 group-focus-within:hidden",
          !display && "text-gray-400",
          overlayClassName,
        )}
      >
        {display || placeholder || PLACEHOLDERS[type]}
      </span>
    </div>
  );
}
