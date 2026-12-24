"use client";

import { useState, useCallback } from "react";
import { DistributionHeatmap } from "./DistributionHeatmap";
import { AnalysisTable } from "./AnalysisTable";
import { useAllocationPreview } from "./hooks/useAllocationPreview";
import { canRunAlgorithm } from "@/lib/domain/event-status";
import { ScopeBadge } from "@/components/ui/ScopeBadge";
import type { EnvironmentStatus } from "@prisma/client";

interface Props {
  environmentId: string;
  eventStatus: string;
  eventName: string;
}

const BUTTON = "px-4 py-2 rounded text-sm disabled:opacity-50";
const SECONDARY = `${BUTTON} bg-gray-100 hover:bg-gray-200`;
const PRIMARY = `${BUTTON} bg-blue-600 text-white hover:bg-blue-700`;

export function DistributionControlCenter({
  environmentId,
  eventStatus,
  eventName,
}: Props) {
  const { preview, isBusy, runPreview, commit, discard: discardPreview } =
    useAllocationPreview(environmentId);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(
    new Set(),
  );
  // Bumped after a commit so the heatmap and analysis reload their data
  const [refreshKey, setRefreshKey] = useState(0);

  const canRun = canRunAlgorithm(eventStatus as EnvironmentStatus);
  const selectedCount = selectedMemberIds.size;

  const handlePreview = useCallback(() => {
    return runPreview(
      selectedCount > 0 ? { memberIds: [...selectedMemberIds] } : undefined,
    );
  }, [runPreview, selectedCount, selectedMemberIds]);

  const discard = useCallback(() => {
    discardPreview();
    setSelectedMemberIds(new Set());
  }, [discardPreview]);

  const handleCommit = useCallback(async () => {
    await commit();
    // Success or failure: the data may have changed, so drop the ticks and reload the views
    setSelectedMemberIds(new Set());
    setRefreshKey((k) => k + 1);
  }, [commit]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-bold text-gray-900">Availability Heatmap</h3>
        <ScopeBadge level="trade" />
        <span className="text-sm font-bold text-gray-700 bg-gray-50 px-3 py-1 rounded-lg">
          {eventName}
        </span>
      </div>
      <div className="flex gap-2 flex-wrap items-center">
        {preview ? (
          <>
            <button onClick={handleCommit} disabled={isBusy} className={PRIMARY}>
              Commit preview
            </button>
            <button onClick={discard} disabled={isBusy} className={SECONDARY}>
              Discard
            </button>
            <span className="text-sm text-amber-600">
              Preview — not committed. {preview.assignments.length} assignments,{" "}
              {preview.violations.length} violations.
            </span>
          </>
        ) : (
          <>
            <button
              onClick={handlePreview}
              disabled={!canRun || isBusy}
              className={PRIMARY}
            >
              {isBusy
                ? "Running..."
                : selectedCount > 0
                  ? `Preview ${selectedCount} selected`
                  : "Preview all"}
            </button>
            {!canRun && (
              <span className="text-sm text-gray-500">
                Algorithm can only run when trade status is Assigning
              </span>
            )}
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <DistributionHeatmap
          key={`heatmap-${refreshKey}`}
          environmentId={environmentId}
          tradeName={eventName}
          preview={preview}
          selectedMemberIds={selectedMemberIds}
          onSelectedMemberIdsChange={setSelectedMemberIds}
          highlightMemberId={selectedMemberId}
          onMemberSelect={setSelectedMemberId}
        />
        <AnalysisTable
          key={`analysis-${refreshKey}`}
          environmentId={environmentId}
          onMemberSelect={setSelectedMemberId}
          selectedMemberId={selectedMemberId}
        />
      </div>
    </div>
  );
}
