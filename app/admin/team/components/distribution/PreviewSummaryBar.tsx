"use client";

import type { AllocationPreview } from "@/lib/domain/allocation";

interface Props {
  preview: AllocationPreview;
  // Number of shifts in the trade, not the number of assignments
  shiftCount: number;
}

// Shows the state of a preview only. Commit, Discard and Export live in the toolbar.
export function PreviewSummaryBar({ preview, shiftCount }: Props) {
  const coverage = Object.values(preview.shiftCoverage);
  const filled = coverage.filter((c) => c.assigned >= c.capacity).length;
  const openSlots = coverage.reduce(
    (sum, c) => sum + Math.max(0, c.capacity - c.assigned),
    0,
  );

  return (
    <div
      className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-xs"
      data-testid="preview-summary-bar"
    >
      <div className="flex gap-4 font-medium">
        <span>
          filled {filled}/{shiftCount}
        </span>
        <span>open slots {openSlots}</span>
      </div>
      {preview.violations.length > 0 && (
        <ul className="mt-1 list-disc pl-4 text-red-600">
          {preview.violations.map((v, i) => (
            <li key={i}>{v.detail}</li>
          ))}
        </ul>
      )}
      {preview.ruleMatchSummaries.length > 0 && (
        <ul className="mt-1 list-disc pl-4 text-gray-600">
          {preview.ruleMatchSummaries.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
