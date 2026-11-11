"use client";

import { useState, useCallback } from "react";
import { DistributionHeatmap } from "./DistributionHeatmap";
import { AnalysisTable } from "./AnalysisTable";
import { useAllocationPreview } from "./hooks/useAllocationPreview";
import { useToast } from "@/components/ui/Toast";
import { canRunAlgorithm } from "@/lib/domain/event-status";
import { unwrapApiResponse } from "@/lib/api-errors";
import { exportDistributionAnalysisToPDF } from "@/lib/utils/export";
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
  const toast = useToast();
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

  const handleExportPdf = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/environments/${environmentId}/distribution/analysis`,
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Export failed");
      const data = unwrapApiResponse<{ members: never[] }>(json);
      exportDistributionAnalysisToPDF(eventName, data.members);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  }, [environmentId, eventName, toast]);

  return (
    <div className="space-y-4">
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
        <button onClick={handleExportPdf} className={SECONDARY}>
          Export PDF
        </button>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <DistributionHeatmap
          key={`heatmap-${refreshKey}`}
          environmentId={environmentId}
          preview={preview}
          selectedMemberIds={selectedMemberIds}
          onSelectedMemberIdsChange={setSelectedMemberIds}
          highlightMemberId={selectedMemberId}
          onMemberSelect={setSelectedMemberId}
        />
        <AnalysisTable
          key={`analysis-${refreshKey}`}
          environmentId={environmentId}
          eventName={eventName}
          onMemberSelect={setSelectedMemberId}
          selectedMemberId={selectedMemberId}
        />
      </div>
    </div>
  );
}
