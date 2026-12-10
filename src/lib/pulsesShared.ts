/** Shared types and tag metadata for 48-hour Snow Pulses & 3D Freeride Line Cards. */

export const PULSE_TAGS = ["powder", "chalk", "corn", "windbuff", "groomed", "tracked", "crust", "sharky"] as const;
export type PulseTag = (typeof PULSE_TAGS)[number];

export const PULSE_TAG_META: Record<PulseTag, { label: string; color: string }> = {
  powder: { label: "Powder", color: "#38bdf8" },
  chalk: { label: "Chalk", color: "#818cf8" },
  corn: { label: "Spring Corn", color: "#facc15" },
  windbuff: { label: "Windbuff", color: "#2dd4bf" },
  groomed: { label: "Corduroy", color: "#60a5fa" },
  tracked: { label: "Tracked", color: "#94a3b8" },
  crust: { label: "Crust", color: "#fb923c" },
  sharky: { label: "Sharky / Thin", color: "#f87171" },
};

export const isPulseTag = (v: unknown): v is PulseTag => typeof v === "string" && (PULSE_TAGS as readonly string[]).includes(v);

export interface PulseView {
  id: string;
  mountain: string;
  zone: string;
  lat: number;
  lon: number;
  tag: PulseTag;
  snowDepthCm: number | null;
  notes: string | null;
  visibility: string;
  verifiedOnSnow: boolean;
  createdAt: string;
  expiresAt: string;
  user: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null };
  isMine: boolean;
}

export interface LineCardView {
  id: string;
  mountain: string;
  name: string;
  trailRef: string | null;
  lat: number;
  lon: number;
  maxPitchDeg: number;
  avgPitchDeg: number;
  verticalM: number;
  aspect: string;
  visibility: string;
  notes: string | null;
  createdAt: string;
  user: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null };
  isMine: boolean;
}
