/**
 * Full hex-color 3D character fit customization ("get your fit exact").
 * Dependency-free so web, Three.js, API routes, and Expo mobile share the exact schema & sanitizer.
 */

export type RideStyle = "ski" | "snowboard";
export type BoardStance = "regular" | "goofy";
export type HeadgearStyle = "helmet" | "beanie";

export interface SkierKit {
  style: RideStyle;
  stance: BoardStance;
  headgear: HeadgearStyle;
  hasPack: boolean;
  /** All colors are strict 6-digit hex values (#rrggbb) so skiers can match exact Gore-Tex / gear colors */
  jacket: string;
  pants: string;
  headgearColor: string;
  goggles: string;
  boardTop: string;
  boardBase: string;
  packColor: string;
  poleColor: string;
}

export const DEFAULT_SKIER_KIT: SkierKit = {
  style: "ski",
  stance: "regular",
  headgear: "helmet",
  hasPack: true,
  jacket: "#2f7fe0",
  pants: "#23304c",
  headgearColor: "#ffd15c",
  goggles: "#ff9e2c",
  boardTop: "#171e2e",
  boardBase: "#ffcf4a",
  packColor: "#1d2638",
  poleColor: "#b4bfd0",
};

export interface KitPreset {
  id: string;
  name: string;
  kit: SkierKit;
}

export const KIT_PRESETS: KitPreset[] = [
  {
    id: "alpine-pro",
    name: "Gore-Tex Vermilion",
    kit: {
      style: "ski",
      stance: "regular",
      headgear: "helmet",
      hasPack: true,
      jacket: "#e5484d",
      pants: "#1c2433",
      headgearColor: "#f8fafc",
      goggles: "#f59e0b",
      boardTop: "#111827",
      boardBase: "#ef4444",
      packColor: "#272e3f",
      poleColor: "#cbd5e1",
    },
  },
  {
    id: "backcountry-moss",
    name: "Backcountry Moss",
    kit: {
      style: "ski",
      stance: "regular",
      headgear: "helmet",
      hasPack: true,
      jacket: "#2f6f5e",
      pants: "#3a3228",
      headgearColor: "#e67e22",
      goggles: "#fbbf24",
      boardTop: "#1e293b",
      boardBase: "#22c55e",
      packColor: "#18181b",
      poleColor: "#a1a1aa",
    },
  },
  {
    id: "park-boarder",
    name: "Park Rat (Board)",
    kit: {
      style: "snowboard",
      stance: "regular",
      headgear: "beanie",
      hasPack: false,
      jacket: "#7c3aed",
      pants: "#d6d3d1",
      headgearColor: "#f43f5e",
      goggles: "#38bdf8",
      boardTop: "#0f172a",
      boardBase: "#ec4899",
      packColor: "#1e293b",
      poleColor: "#cbd5e1",
    },
  },
  {
    id: "90s-throwback",
    name: "90s Neon Throwback",
    kit: {
      style: "ski",
      stance: "regular",
      headgear: "beanie",
      hasPack: false,
      jacket: "#06b6d4",
      pants: "#ec4899",
      headgearColor: "#facc15",
      goggles: "#a855f7",
      boardTop: "#f43f5e",
      boardBase: "#a3e635",
      packColor: "#1e1b4b",
      poleColor: "#fde047",
    },
  },
  {
    id: "stealth-freeride",
    name: "Stealth Freeride",
    kit: {
      style: "snowboard",
      stance: "goofy",
      headgear: "helmet",
      hasPack: true,
      jacket: "#18181b",
      pants: "#27272a",
      headgearColor: "#09090b",
      goggles: "#34d399",
      boardTop: "#18181b",
      boardBase: "#f59e0b",
      packColor: "#3f3f46",
      poleColor: "#94a3b8",
    },
  },
];

const HEX_RE = /^#[0-9a-f]{6}$/i;

export function normalizeHex(v: unknown, fallback: string): string {
  if (typeof v !== "string") return fallback;
  const trimmed = v.trim();
  if (HEX_RE.test(trimmed)) return trimmed.toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

/** Validates and normalizes any user-supplied or stored kit object/JSON string into a safe SkierKit. */
export function parseSkierKit(raw: unknown, fallbackJacket?: string): SkierKit {
  let obj: Record<string, unknown> = {};
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") obj = parsed as Record<string, unknown>;
    } catch {
      // fall through to defaults
    }
  } else if (raw && typeof raw === "object") {
    obj = raw as Record<string, unknown>;
  }

  const baseJacket = normalizeHex(fallbackJacket, DEFAULT_SKIER_KIT.jacket);
  return {
    style: obj.style === "snowboard" ? "snowboard" : "ski",
    stance: obj.stance === "goofy" ? "goofy" : "regular",
    headgear: obj.headgear === "beanie" ? "beanie" : "helmet",
    hasPack: typeof obj.hasPack === "boolean" ? obj.hasPack : DEFAULT_SKIER_KIT.hasPack,
    jacket: normalizeHex(obj.jacket, baseJacket),
    pants: normalizeHex(obj.pants, DEFAULT_SKIER_KIT.pants),
    headgearColor: normalizeHex(obj.headgearColor, DEFAULT_SKIER_KIT.headgearColor),
    goggles: normalizeHex(obj.goggles, DEFAULT_SKIER_KIT.goggles),
    boardTop: normalizeHex(obj.boardTop, DEFAULT_SKIER_KIT.boardTop),
    boardBase: normalizeHex(obj.boardBase, DEFAULT_SKIER_KIT.boardBase),
    packColor: normalizeHex(obj.packColor, DEFAULT_SKIER_KIT.packColor),
    poleColor: normalizeHex(obj.poleColor, DEFAULT_SKIER_KIT.poleColor),
  };
}
