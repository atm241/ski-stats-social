import type { SkierKit } from "@/lib/skierKit";

/** Compact visual badge showing a skier/snowboarder's exact hex fit swatches on their profile. */
export function FitBadge({ kit }: { kit: SkierKit }) {
  const swatches = [
    { label: "Jacket", hex: kit.jacket },
    { label: "Bibs", hex: kit.pants },
    { label: kit.headgear === "beanie" ? "Beanie" : "Helmet", hex: kit.headgearColor },
    { label: "Goggles", hex: kit.goggles },
    { label: kit.style === "snowboard" ? "Board" : "Skis", hex: kit.boardBase },
  ];
  return (
    <div className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink-soft">
      <span className="font-medium text-ink">
        {kit.style === "snowboard" ? `Snowboarder (${kit.stance})` : "Skier"} · {kit.headgear === "beanie" ? "Beanie" : "Helmet"}
      </span>
      <span className="flex items-center gap-1" aria-label="Custom 3D fit colors">
        {swatches.map((s) => (
          <span
            key={s.label}
            title={`${s.label}: ${s.hex.toUpperCase()}`}
            className="h-3 w-3 rounded-full border border-line-strong"
            style={{ background: s.hex }}
          />
        ))}
      </span>
    </div>
  );
}
