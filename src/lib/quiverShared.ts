/** Shared constants, types, and wear thresholds for the Digital Quiver (client + server safe). */

export const GEAR_KINDS = ["ski", "snowboard", "touring"] as const;
export type GearKind = (typeof GEAR_KINDS)[number];

export const GEAR_KIND_LABEL: Record<GearKind, string> = {
  ski: "Alpine skis",
  snowboard: "Snowboard",
  touring: "Touring setup",
};

export const MAINTENANCE_KINDS = ["wax", "edge", "tune", "storage_wax"] as const;
export type MaintenanceKind = (typeof MAINTENANCE_KINDS)[number];

export const MAINTENANCE_LABEL: Record<MaintenanceKind, string> = {
  wax: "Hot wax",
  edge: "Edge sharpen",
  tune: "Full tune",
  storage_wax: "Storage wax",
};

/** Maintenance kinds that reset the wax wear meter. */
export const WAX_RESET_KINDS = new Set<string>(["wax", "tune", "storage_wax"]);

/** Default reminder thresholds: ~100,000 vertical ft or 7 ski days since last wax. */
export const WAX_VERT_THRESHOLD_M = 30_480;
export const WAX_DAYS_THRESHOLD = 7;

export const isGearKind = (v: unknown): v is GearKind => typeof v === "string" && (GEAR_KINDS as readonly string[]).includes(v);
export const isMaintenanceKind = (v: unknown): v is MaintenanceKind =>
  typeof v === "string" && (MAINTENANCE_KINDS as readonly string[]).includes(v);

export interface GearMaintenanceLog {
  id: string;
  kind: MaintenanceKind;
  date: string;
  notes: string | null;
}

export interface GearItemView {
  id: string;
  name: string;
  kind: GearKind;
  brand: string | null;
  lengthCm: number | null;
  waistMm: number | null;
  din: number | null;
  bslMm: number | null;
  isDefault: boolean;
  retired: boolean;
  productUrl: string | null;
  totalDays: number;
  totalVerticalM: number;
  totalDistanceM: number;
  lastWaxDate: string | null;
  daysSinceWax: number;
  verticalSinceWaxM: number;
  needsWax: boolean;
  logs: GearMaintenanceLog[];
}

export interface GearWearInput {
  retired: boolean;
  days: { localDate: string; verticalM: number; distanceM: number }[];
  logs: { kind: string; date: string }[];
}

/** Pure wear calculation from a gear item's logged days and maintenance history. */
export function computeGearWear(input: GearWearInput) {
  const sortedLogs = [...input.logs].sort((a, b) => b.date.localeCompare(a.date));
  const lastWaxDate = sortedLogs.find((l) => WAX_RESET_KINDS.has(l.kind))?.date ?? null;
  const totalDates = new Set<string>();
  const sinceDates = new Set<string>();
  let totalVerticalM = 0;
  let totalDistanceM = 0;
  let verticalSinceWaxM = 0;

  for (const d of input.days) {
    totalDates.add(d.localDate);
    totalVerticalM += d.verticalM;
    totalDistanceM += d.distanceM;
    if (!lastWaxDate || d.localDate > lastWaxDate) {
      sinceDates.add(d.localDate);
      verticalSinceWaxM += d.verticalM;
    }
  }

  const daysSinceWax = sinceDates.size;
  const needsWax = !input.retired && (verticalSinceWaxM >= WAX_VERT_THRESHOLD_M || daysSinceWax >= WAX_DAYS_THRESHOLD);
  return {
    totalDays: totalDates.size,
    totalVerticalM,
    totalDistanceM,
    lastWaxDate,
    daysSinceWax,
    verticalSinceWaxM,
    needsWax,
  };
}
