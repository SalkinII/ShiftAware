"use client";

import { useState, useEffect, useCallback } from "react";
import { HeatmapCell } from "./HeatmapCell";
import { PreviewSummaryBar } from "./PreviewSummaryBar";
import { deriveCellState, derivePreviewCellState, CellState } from "./hooks/useCellState";
import { formatDay, formatTime, formatRange } from "@/lib/utils/date-format";
import { resolveShiftLimits } from "@/lib/domain/shift-limits";
import { getShiftLabel } from "@/lib/domain/shift-label";
import { buildDistributionReport } from "@/lib/domain/distribution-report";
import { exportDistributionReport } from "@/lib/utils/export";
import type { ShiftWithRelations, AssignmentState } from "@/lib/algorithm/types";
import type { AllocationPreview } from "@/lib/domain/allocation";
import { apiFetch } from "@/lib/api/client";
import { CAN_ASSIGN_REASON_LABELS, CanAssignResult } from "@/lib/algorithm/can-assign";
import { seedCrossEventConflicts } from "@/lib/algorithm/cross-event-conflicts";

const HEATMAP_API = (environmentId: string) =>
  `/api/environments/${environmentId}/distribution/heatmap`;

type HeatmapShift = ShiftWithRelations & {
  template?: { id?: string; name: string } | null;
};

interface HeatmapData {
  shifts: HeatmapShift[];
  members: { id: string; alias: string; attributes?: Record<string, unknown> }[];
  assignments: { id: string; teamMemberId: string; shiftId: string }[];
  preferences: { teamMemberId: string; shiftId: string; wantLevel: string }[];
  config?: {
    minShiftsPerPerson?: number | null;
    balanceThresholds?: { maxShiftsPerPerson?: number; minRestHours?: number };
  };
  allocationRules?: import("@/lib/algorithm/types").AllocationRule[];
  crossEventAssignments?: { memberId: string; shift: { id: string; environmentId: string; startTime: string; endTime: string } }[];
  attributeDefinitions?: { id: string; name: string; type: string; options?: string[] }[];
}

interface Props {
  environmentId: string;
  tradeName: string;
  preview: AllocationPreview | null;
  selectedMemberIds: Set<string>;
  onSelectedMemberIdsChange: (ids: Set<string>) => void;
  highlightMemberId: string | null;
  onMemberSelect: (id: string | null) => void;
}

export function DistributionHeatmap({
  environmentId,
  tradeName,
  preview,
  selectedMemberIds,
  onSelectedMemberIdsChange,
  highlightMemberId,
  onMemberSelect,
}: Props) {
  const [data, setData] = useState<HeatmapData | null>(null);
  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
  const previewOpen = preview !== null;
  const [templateFilter, setTemplateFilter] = useState<string>("all");
  const [memberSearch, setMemberSearch] = useState<string>("");
  const [attributeKey, setAttributeKey] = useState<string>("all");
  const [attributeValue, setAttributeValue] = useState<string>("all");
  const [loadError, setLoadError] = useState<string | null>(null);

  const refetch = useCallback(() => {
    apiFetch<HeatmapData>(HEATMAP_API(environmentId))
      .then((next) => {
        setLoadError(null);
        setData(next);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "Failed to load heatmap");
      });
  }, [environmentId]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const handleCellToggle = useCallback(
    async (
      memberId: string,
      shiftId: string,
      currentState: CellState,
      reason?: NonNullable<CanAssignResult["reason"]>,
    ) => {
      // Cells are read-only while a preview is open
      if (previewOpen) return;
      if (currentState === "blocked") {
        const label = reason
          ? CAN_ASSIGN_REASON_LABELS[reason]
          : "fails a hard constraint";
        if (!confirm(`This member ${label} for this shift. Assign anyway?`)) {
          return;
        }
      }

      try {
        if (currentState === "assigned" || currentState === "conflict") {
          if (!confirm("Remove this assignment?")) return;
          const assignment = data?.assignments.find(
            (a) => a.teamMemberId === memberId && a.shiftId === shiftId,
          );
          if (!assignment) return;
          await apiFetch(`/api/assignments?id=${assignment.id}`, { method: "DELETE" });
        } else {
          await apiFetch("/api/assignments", {
            method: "POST",
            body: {
              environmentId,
              assignments: [
                {
                  shiftId,
                  teamMemberId: memberId,
                  role: "TEAM_MEMBER",
                  assignmentType: "MANUAL",
                },
              ],
            },
          });
        }

        refetch();
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Failed to update assignment");
      }
    },
    [environmentId, data?.assignments, refetch, previewOpen],
  );

  const toggleMemberSelection = useCallback(
    (memberId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (previewOpen) return;
      const next = new Set(selectedMemberIds);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      onSelectedMemberIdsChange(next);
    },
    [previewOpen, selectedMemberIds, onSelectedMemberIdsChange],
  );

  if (!data) {
    if (loadError) {
      return <div role="alert" className="text-sm text-red-600">{loadError}</div>;
    }
    return <div className="text-sm text-gray-400">Loading heatmap...</div>;
  }

  const shifts = data.shifts ?? [];
  const members = data.members ?? [];
  const allShiftsMap = new Map(shifts.map((s) => [s.id, s]));
  const crossEventMemberShifts = new Map<string, string[]>();
  seedCrossEventConflicts(
    crossEventMemberShifts,
    allShiftsMap,
    (data.crossEventAssignments ?? []).map(({ memberId, shift }) => ({
      memberId,
      shift: {
        ...shift,
        preferences: [],
        assignments: [],
        requiredRoles: [],
        environment: { id: shift.environmentId, startDate: shift.startTime, endDate: shift.endTime },
      } as unknown as ShiftWithRelations,
    })),
  );
  const visibleShifts =
    templateFilter === "all"
      ? shifts
      : shifts.filter((s) => (s.templateId ?? "unassigned") === templateFilter);

  const templateOptions = [
    ...new Map(
      shifts.map((s) => [s.templateId ?? "unassigned", getShiftLabel(s)]),
    ),
  ];

  const attributeKeys = [
    ...new Set([
      ...members.flatMap((m) => Object.keys(m.attributes ?? {})),
      ...(data.attributeDefinitions ?? []).map((d) => d.name),
    ]),
  ];
  const attributeDefsByName = new Map(
    (data.attributeDefinitions ?? []).map((d) => [d.name, d]),
  );
  const selectedAttributeDef =
    attributeKey === "all" ? undefined : attributeDefsByName.get(attributeKey);
  const attributeValues =
    attributeKey === "all"
      ? []
      : selectedAttributeDef?.type === "BOOLEAN"
        ? ["true", "false"]
        : selectedAttributeDef?.type === "SELECT" ||
            selectedAttributeDef?.type === "MULTISELECT"
          ? (selectedAttributeDef.options ?? [])
          : [
              ...new Set(
                members
                  .map((m) => m.attributes?.[attributeKey])
                  .filter((v) => v !== undefined)
                  .map((v) => String(v)),
              ),
            ];

  const visibleMembers = members.filter((m) => {
    if (
      memberSearch.trim() &&
      !m.alias.toLowerCase().includes(memberSearch.trim().toLowerCase())
    ) {
      return false;
    }
    if (attributeKey !== "all" && attributeValue !== "all") {
      const rawValue = (m.attributes ?? {})[attributeKey];
      if (selectedAttributeDef?.type === "MULTISELECT") {
        if (!Array.isArray(rawValue) || !rawValue.includes(attributeValue)) {
          return false;
        }
      } else if (String(rawValue) !== attributeValue) {
        return false;
      }
    }
    return true;
  });

  const timeConstraintAttrNames = (data.attributeDefinitions ?? [])
    .filter((d) => d.type === "TIME_CONSTRAINT")
    .map((d) => d.name);

  const shiftLimits = resolveShiftLimits(data.config);
  const canAssignConfig = {
    maxShiftsPerPerson: shiftLimits.maxShifts ?? Infinity,
    minRestMs: shiftLimits.minRestHours * 3600000,
  };

  const previewScope = preview?.scope ? new Set(preview.scope.memberIds) : null;
  const previewPairs = new Set(
    (preview?.assignments ?? []).map((a) => `${a.teamMemberId}:${a.shiftId}`),
  );

  // One PDF for both states: the open preview, or the current assignments
  const handleExportPdf = () => {
    exportDistributionReport(
      buildDistributionReport({
        mode: preview ? "preview" : "final",
        tradeName,
        heatmap: data,
        preview,
        limits: shiftLimits,
        now: new Date(),
      }),
    );
  };

  return (
    <div className="overflow-auto border rounded p-3">
      {preview && <PreviewSummaryBar preview={preview} shiftCount={shifts.filter((s) => s.capacity > 0).length} />}
      {loadError && (
        <div role="alert" className="text-sm text-red-600 mb-2">{loadError}</div>
      )}
      <div className="flex items-center gap-2 mb-3">
        <span className="text-sm font-medium">Heatmap</span>
        <select
          value={templateFilter}
          onChange={(e) => setTemplateFilter(e.target.value)}
          className="text-xs border rounded px-2 py-1"
        >
          <option value="all">All templates</option>
          {templateOptions.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <input
          type="text"
          placeholder="Search member..."
          value={memberSearch}
          onChange={(e) => setMemberSearch(e.target.value)}
          className="text-xs border rounded px-2 py-1 w-32"
        />
        <label className="sr-only" htmlFor="heatmap-attribute-key">
          Attribute
        </label>
        <select
          id="heatmap-attribute-key"
          aria-label="Attribute"
          value={attributeKey}
          onChange={(e) => {
            setAttributeKey(e.target.value);
            setAttributeValue("all");
          }}
          className="text-xs border rounded px-2 py-1"
        >
          <option value="all">All attributes</option>
          {attributeKeys.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        {attributeKey !== "all" && (
          <>
            <label className="sr-only" htmlFor="heatmap-attribute-value">
              Attribute value
            </label>
            <select
              id="heatmap-attribute-value"
              aria-label="Attribute value"
              value={attributeValue}
              onChange={(e) => setAttributeValue(e.target.value)}
              className="text-xs border rounded px-2 py-1"
            >
              <option value="all">Any value</option>
              {attributeValues.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </>
        )}
        <button
          type="button"
          onClick={handleExportPdf}
          className="ml-auto text-xs px-2 py-1 border rounded hover:bg-gray-50"
        >
          Export PDF
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs">
          <thead>
            <tr>
              <th className="w-6" />
              <th className="w-24 text-left pr-2">Member</th>
              {visibleShifts.map((s) => {
                const start = new Date(s.startTime);
                const end = new Date(s.endTime);
                const day = formatDay(start);
                const startTime = formatTime(start);
                return (
                  <th
                    key={s.id}
                    className="w-14 text-center px-0.5 align-bottom"
                    title={`${getShiftLabel(s)} · ${formatRange(start, end)}`}
                  >
                    <div className="flex flex-col leading-tight">
                      <span className="text-[9px] text-gray-500">
                        {day}
                      </span>
                      <span className="text-[10px] font-medium">
                        {startTime}
                      </span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleMembers.map((member) => {
              const memberShifts = (data.assignments ?? [])
                .filter((a) => a.teamMemberId === member.id)
                .map((a) => a.shiftId);

              const state: AssignmentState = {
                assignments: new Map(),
                memberShifts: new Map([[member.id, memberShifts]]),
                crossEventShifts: new Map([
                  [member.id, crossEventMemberShifts.get(member.id) ?? []],
                ]),
                shiftCoverage: new Map(
                  shifts.map((s) => [
                    s.id,
                    (data.assignments ?? []).filter((a) => a.shiftId === s.id)
                      .length,
                  ]),
                ),
                reservedSlots: new Map(),
              };

              return (
                <tr
                  key={member.id}
                  className={highlightMemberId === member.id ? "bg-yellow-50" : ""}
                  onClick={() =>
                    onMemberSelect(
                      member.id === highlightMemberId ? null : member.id,
                    )
                  }
                >
                  <td className="px-1" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedMemberIds.has(member.id)}
                      disabled={previewOpen}
                      onChange={() => {}}
                      onClick={(e) => toggleMemberSelection(member.id, e)}
                      aria-label={`Select ${member.alias}`}
                    />
                  </td>
                  <td className="pr-2 font-medium cursor-pointer">{member.alias}</td>
                  {visibleShifts.map((shift) => {
                    const isAssigned = memberShifts.includes(shift.id);
                    const hasWant = (data.preferences ?? []).some(
                      (p) =>
                        p.teamMemberId === member.id &&
                        p.shiftId === shift.id &&
                        p.wantLevel === "WANT",
                    );
                    const memberAttrs = new Map(
                      Object.entries(member.attributes ?? {}),
                    ) as Map<string, string>;
                    const previewState = preview
                      ? derivePreviewCellState(
                          isAssigned,
                          previewPairs.has(`${member.id}:${shift.id}`),
                          previewScope === null || previewScope.has(member.id),
                        )
                      : null;
                    const { state: cellState, reason } = previewState
                      ? { state: previewState, reason: undefined }
                      : deriveCellState(
                          member.id,
                          shift,
                          isAssigned,
                          hasWant,
                          state,
                          canAssignConfig,
                          data.allocationRules ?? [],
                          allShiftsMap,
                          memberAttrs,
                          timeConstraintAttrNames,
                        );

                    return (
                      <td key={shift.id} className="px-0.5">
                        <HeatmapCell
                          state={cellState}
                          reason={reason}
                          memberId={member.id}
                          shiftId={shift.id}
                          selected={selectedCells.has(`${member.id}:${shift.id}`)}
                          onToggle={handleCellToggle}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
