export interface LaneConfig {
  /** Unique identifier: template.id or "unassigned" */
  id: string;
  /** Template ID for matching shifts; null for Unassigned lane */
  templateId: string | null;
  /** Display label */
  label: string;
  /** Lane colour from palette */
  color: string;
  /** Vertical order */
  order: number;
}

/** Minimal template shape needed for lane derivation */
export interface TemplateLike {
  id: string;
  name: string;
  color?: string | null;
  laneOrder?: number | null;
}

/** Unassigned lane ID for shifts with templateId = null */
export const UNASSIGNED_LANE_ID = "unassigned";

import { getPaletteColor } from "@/lib/utils/palette";

/**
 * Derive lane configuration from assigned templates.
 * One lane per template, colours from cycling palette.
 */
export function deriveLanesFromTemplates(
  templates: TemplateLike[],
): LaneConfig[] {
  if (!templates || templates.length === 0) {
    return [];
  }

  const lanes: LaneConfig[] = templates.map((t, index) => ({
    id: t.id,
    templateId: t.id,
    label: t.name,
    color: t.color || getPaletteColor(index),
    order: t.laneOrder ?? index,
  }));

  // Add Notes catch-all lane for shifts with templateId = null, and for markers
  lanes.push({
    id: UNASSIGNED_LANE_ID,
    templateId: null,
    label: "Notes",
    color: "#6b7280",
    order: 999,
  });

  return lanes.sort((a, b) => a.order - b.order);
}
