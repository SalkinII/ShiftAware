"use client";

import { cn } from "@/lib/utils";

export type ScopeLevel = "global" | "festival" | "trade";

const LABELS: Record<ScopeLevel, string> = {
  global: "Global",
  festival: "Festival",
  trade: "Trade",
};

/**
 * Shows which level a setting belongs to: the whole system, a festival, or one trade (environment).
 */
export function ScopeBadge({ level, className }: { level: ScopeLevel; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        level === "global" && "bg-stone-200 text-stone-700",
        level === "festival" && "bg-primary-50 text-primary-700",
        level === "trade" && "bg-amber-50 text-amber-700",
        className,
      )}
      data-scope={level}
    >
      {LABELS[level]}
    </span>
  );
}
