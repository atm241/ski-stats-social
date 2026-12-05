export type ChallengeMetric = "vertical" | "days" | "runs" | "resorts" | "uphill";

export const CHALLENGE_METRICS: Record<ChallengeMetric, { label: string; unit: string; defaultTarget: number; min: number; max: number }> = {
  vertical: { label: "Vertical feet", unit: "ft", defaultTarget: 100_000, min: 5_000, max: 2_000_000 },
  days: { label: "Days on snow", unit: "days", defaultTarget: 20, min: 2, max: 200 },
  runs: { label: "Runs skied", unit: "runs", defaultTarget: 200, min: 10, max: 5_000 },
  resorts: { label: "Unique resorts", unit: "resorts", defaultTarget: 5, min: 2, max: 100 },
  uphill: { label: "Skin / Uphill feet", unit: "ft", defaultTarget: 25_000, min: 1_000, max: 500_000 },
};

export function formatChallengeValue(metric: ChallengeMetric, value: number): string {
  const unit = CHALLENGE_METRICS[metric]?.unit ?? "";
  return `${Math.round(value).toLocaleString()} ${unit}`.trim();
}
