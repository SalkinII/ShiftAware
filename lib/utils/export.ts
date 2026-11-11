import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { format } from "date-fns";
import { formatTimestamp } from "@/lib/utils/date-format";
import type { DistributionReport } from "@/lib/domain/distribution-report";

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
