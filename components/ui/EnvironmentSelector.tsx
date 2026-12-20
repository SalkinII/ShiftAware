// components/ui/EnvironmentSelector.tsx
"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface EnvironmentSummary {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface EnvironmentSelectorProps {
  environments: EnvironmentSummary[];
  selectedEnvironmentId: string | null;
  onSelect: (environmentId: string | null) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export function EnvironmentSelector({
  environments,
  selectedEnvironmentId,
  onSelect,
  placeholder = "Select an environment",
  className,
  disabled = false,
}: EnvironmentSelectorProps) {
  return (
    <div className={cn("relative", className)}>
      <select
        value={selectedEnvironmentId || ""}
        onChange={(e) => onSelect(e.target.value || null)}
        disabled={disabled}
        className={cn(
          "appearance-none bg-white border border-gray-200 rounded-lg px-4 py-2 pr-10",
          "text-sm font-medium text-gray-700 w-full",
          "focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500",
          "disabled:opacity-50 disabled:cursor-not-allowed",
          "cursor-pointer min-w-[200px]",
        )}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {environments.map((env) => (
          <option key={env.id} value={env.id}>
            {env.name}
          </option>
        ))}
      </select>
      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
    </div>
  );
}
