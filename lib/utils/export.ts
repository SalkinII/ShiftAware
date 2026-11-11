import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { format } from "date-fns";
import { getShiftLabel } from "@/lib/domain/shift-label";
import { formatTimestamp } from "@/lib/utils/date-format";
import type { DistributionReport } from "@/lib/domain/distribution-report";

interface ExportOptions {
  orientation?: "portrait" | "landscape";
  memberId?: string;
  includePseudonymMap?: boolean;
  title?: string;
}

export function exportScheduleToPDF(
  shifts: any[],
  options: ExportOptions = {},
) {
  const {
    orientation = "landscape",
    memberId,
    includePseudonymMap = false,
    title,
  } = options;

  // Optimized single-pass processing: filter, calculate coverage, build member map, and prepare table data
  const processedData = (() => {
    let totalCapacity = 0;
    let totalFilled = 0;
    const filteredShifts: any[] = [];
    const memberMap = new Map<string, { alias: string }>();
    let memberAlias: string | undefined;
    let eventName: string | undefined;

    // Single pass: filter shifts, calculate coverage, build member map
    for (const shift of shifts) {
      if (!eventName && shift.environment?.name) {
        eventName = shift.environment.name;
      }

      let assignments = shift.assignments || [];

      // Filter assignments if memberId specified
      if (memberId) {
        assignments = assignments.filter(
          (a: any) =>
            a.teamMemberId === memberId || a.teamMember?.id === memberId,
        );
        if (assignments.length === 0) continue;

        // Find member alias during filtering (first match)
        if (!memberAlias) {
          const assignment = assignments.find(
            (a: any) =>
              a.teamMember?.id === memberId || a.teamMemberId === memberId,
          );
          memberAlias = assignment?.teamMember?.alias;
        }
      }

      // Build member map for pseudonym mapping
      if (includePseudonymMap) {
        for (const assignment of assignments) {
          if (assignment.teamMember?.id) {
            const id = assignment.teamMember.id;
            if (!memberMap.has(id)) {
              memberMap.set(id, { alias: assignment.teamMember.alias });
            }
          }
        }
      }

      // Calculate coverage during filtering
      const capacity = shift.capacity || 0;
      const filled = assignments.length;
      totalCapacity += capacity;
      totalFilled += filled;

      filteredShifts.push({
        ...shift,
        assignments,
        _parsedStart: new Date(shift.startTime),
        _parsedEnd: new Date(shift.endTime),
        _assignmentCount: filled,
        _capacity: capacity,
      });
    }

    return {
      filteredShifts,
      totalCapacity,
      totalFilled,
      memberMap,
      memberAlias,
      eventName: title || eventName || "ShiftAware Schedule",
    };
  })();

  if (processedData.filteredShifts.length === 0) {
    throw new Error("No shifts available to export");
  }

  const doc = new jsPDF({ orientation, unit: "pt", format: "a4" });
  const timestamp = format(new Date(), "yyyy-MM-dd HH:mm:ss");
  const pageWidth = doc.internal.pageSize.getWidth();
  const coverage =
    processedData.totalCapacity === 0
      ? 0
      : Math.round(
          (processedData.totalFilled / processedData.totalCapacity) * 100,
        );

  // Title
  doc.setFontSize(18);
  doc.text(processedData.eventName, 40, 40);

  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Generated on: ${timestamp}`, 40, 56);
  if (memberId) {
    doc.text(
      `Scope: Member ${processedData.memberAlias ? `"${processedData.memberAlias}"` : memberId}`,
      40,
      70,
    );
  }

  // Coverage summary
  doc.setFontSize(11);
  doc.text(
    `Coverage: ${coverage}% (${processedData.totalFilled}/${processedData.totalCapacity})`,
    40,
    memberId ? 86 : 76,
  );

  // Pre-sort shifts by start time (using pre-parsed dates)
  const sortedShifts = [...processedData.filteredShifts].sort(
    (a, b) => a._parsedStart.getTime() - b._parsedStart.getTime(),
  );

  // Build table data efficiently (dates already parsed, reuse them)
  const tableData = sortedShifts.map((shift) => {
    // Use pre-parsed dates
    const startTime = format(shift._parsedStart, "MMM d, HH:mm");
    const endTime = format(shift._parsedEnd, "HH:mm");

    // Build assignment string efficiently
    const assignmentStrings: string[] = [];
    for (const assignment of shift.assignments) {
      const member = assignment.teamMember;
      if (member?.alias) {
        assignmentStrings.push(member.alias);
      }
    }
    const assignments =
      assignmentStrings.length > 0 ? assignmentStrings.join(", ") : "None";

    // Use pre-calculated values
    const staffed = `${shift._assignmentCount}/${shift._capacity}`;
    const status =
      shift._assignmentCount >= shift._capacity
        ? "Fully Staffed"
        : shift._assignmentCount > 0
          ? "Partial"
          : "Unstaffed";

    const shiftLabel = getShiftLabel(shift);

    return [startTime, endTime, shiftLabel, assignments, staffed, status];
  });

  const assignmentsWidth = Math.max(
    180,
    pageWidth - (70 + 60 + 110 + 70 + 70 + 80),
  );

  autoTable(doc, {
    startY: memberId ? 104 : 96,
    head: [["Start", "End", "Shift", "Assignments", "Staffing", "Status"]],
    body: tableData,
    theme: "striped",
    styles: {
      fontSize: 8,
      cellPadding: 4,
      overflow: "linebreak",
      valign: "middle",
    },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 70 },
      1: { cellWidth: 60 },
      2: { cellWidth: 110 },
      3: { cellWidth: assignmentsWidth },
      4: { cellWidth: 70 },
      5: { cellWidth: 80 },
    },
    margin: { left: 40, right: 40 },
  });

  // Pseudonym map (already built during initial pass)
  if (includePseudonymMap && processedData.memberMap.size > 0) {
    const rows = Array.from(processedData.memberMap.values()).map((entry) => [
      entry.alias || "Unknown",
    ]);
    doc.addPage();
    doc.setFontSize(14);
    doc.text("Pseudonym Mapping", 40, 40);
    autoTable(doc, {
      startY: 54,
      head: [["Alias"]],
      body: rows,
      theme: "striped",
      styles: { fontSize: 9, cellPadding: 4 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 40, right: 40 },
    });
  }

  // Footer (optimized: calculate text once, reuse)
  const pageCount = (doc as any).internal.getNumberOfPages();
  const footerText = `Page {page} of ${pageCount} - Privacy-first shift management`;
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.text(
      footerText.replace("{page}", String(i)),
      pageWidth / 2,
      pageHeight - 10,
      { align: "center" },
    );
  }

  // Cache filename generation
  const filename = `${processedData.eventName.replace(/\s+/g, "_")}_Schedule_${format(new Date(), "yyyyMMdd")}.pdf`;
  doc.save(filename);
}

function formatLimits(m: { minShifts: number; maxShifts: number | null }): string {
  return m.maxShifts === null ? `${m.minShifts}+` : `${m.minShifts}–${m.maxShifts}`;
}

// Plain table-cell labels for the reasons canAssign blocks a member
const REASON_SHORT_LABEL: Record<string, string> = {
  max_shifts: "at maximum",
  time_conflict: "overlapping shift",
  cross_event_conflict: "other trade",
  filter_rule: "attribute rule",
  capacity: "over capacity",
  outside_availability: "not present",
  blackout_window: "blackout",
};

// Plain labels for the violation kinds of an allocation run
const VIOLATION_KIND_LABEL: Record<string, string> = {
  min_shifts: "below minimum",
  max_shifts: "above maximum",
  time_conflict: "overlapping shift",
  balance_rule: "balance rule",
  filter_rule: "attribute rule",
  capacity: "over capacity",
};

function formatOpen(shift: DistributionReport["days"][number]["shifts"][number]): string {
  if (shift.capacity - shift.filled <= 0) return "-";
  const blocked = Object.values(shift.blockedByReason).reduce((a, b) => a + b, 0);
  const reasons = Object.entries(shift.blockedByReason)
    .map(([reason, n]) => `${n} ${REASON_SHORT_LABEL[reason] ?? reason}`)
    .join(", ");
  return `${shift.eligibleUnassigned.length} eligible${
    shift.eligibleUnassigned.length > 0 ? ` (${shift.eligibleUnassigned.join(", ")})` : ""
  } / ${blocked} blocked${reasons ? ` (${reasons})` : ""}`;
}

export function exportDistributionReport(report: DistributionReport) {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const preview = report.mode === "preview";

  doc.setFontSize(18);
  doc.text(`${report.tradeName} - Distribution`, 40, 40);

  doc.setFontSize(11);
  doc.setTextColor(preview ? 180 : 100);
  doc.text(
    preview ? `PREVIEW, not committed - Seed: ${report.seed}` : "Final distribution",
    40,
    58,
  );
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Generated on: ${formatTimestamp(report.generatedAt)}`, 40, 72);

  const { filled, capacity, openSlots, violationsByKind } = report.summary;
  const violationTotal = Object.values(violationsByKind).reduce((a, b) => a + b, 0);
  const kinds = Object.entries(violationsByKind)
    .map(([kind, n]) => `${n} ${VIOLATION_KIND_LABEL[kind] ?? kind}`)
    .join(", ");
  doc.setFontSize(11);
  doc.text(
    `Filled: ${filled}/${capacity}   Open slots: ${openSlots}   Violations: ${violationTotal}${kinds ? ` (${kinds})` : ""}`,
    40,
    90,
  );

  let y = 104;
  const nextY = () => ((doc as any).lastAutoTable?.finalY ?? y) + 24;
  const heading = (text: string) => {
    if (y > pageHeight - 100) {
      doc.addPage();
      y = 40;
    }
    doc.setFontSize(12);
    doc.setTextColor(0);
    doc.text(text, 40, y);
    y += 8;
  };
  const styles = { fontSize: 8, cellPadding: 4, overflow: "linebreak", valign: "middle" } as const;
  const headStyles = { fillColor: [15, 23, 42] as [number, number, number], textColor: 255, fontSize: 8 };

  for (const day of report.days) {
    heading(day.day);
    autoTable(doc, {
      startY: y,
      head: [["Shift", "Time", "Members", "Filled", "Open: eligible / blocked"]],
      body: day.shifts.map((s) => [
        s.label,
        s.time,
        s.members.join(", ") || "-",
        `${s.filled}/${s.capacity}`,
        formatOpen(s),
      ]),
      theme: "striped",
      styles,
      headStyles,
      margin: { left: 40, right: 40 },
    });
    y = nextY();
  }

  heading("Members");
  autoTable(doc, {
    startY: y,
    head: [["Member", "Assigned", "Min", "Max", "Violations"]],
    body: report.members.map((m) => [
      m.alias,
      `${m.assigned} of ${formatLimits(m)}`,
      m.minShifts,
      m.maxShifts ?? "none",
      m.violations.length > 0 ? m.violations.join("; ") : "None",
    ]),
    theme: "striped",
    styles,
    headStyles,
    margin: { left: 40, right: 40 },
  });

  const pageCount = (doc as any).internal.getNumberOfPages();
  const footerText = `Page {page} of ${pageCount} - Privacy-first shift management`;
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text(footerText.replace("{page}", String(i)), pageWidth / 2, pageHeight - 10, {
      align: "center",
    });
  }

  const filename = `${report.tradeName.replace(/\s+/g, "_")}_Distribution_${preview ? "Preview" : "Final"}_${format(report.generatedAt, "yyyyMMdd")}.pdf`;
  doc.save(filename);
}
