import type { DayMap } from "@/lib/mountain/maps";

/** A day's track on its mountain's trail map: runs solid, lifts and climbs dashed. */
export function DayMapImage({ map, label }: { map: DayMap; label: string }) {
  const [x, y, w, h] = map.view;
  const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" } as const;
  return (
    <svg viewBox={map.view.join(" ")} preserveAspectRatio="xMidYMid slice" className="h-full w-full" role="img" aria-label={label}>
      <rect x={x - w} y={y - h} width={w * 3} height={h * 3} fill={map.image ? "#cfdbe6" : "var(--color-raised)"} />
      {map.image && <image href={map.image.url} width={map.image.width} height={map.image.height} />}
      <path d={map.lifts} {...line} stroke={map.image ? "#3b4754" : "var(--color-ink-soft)"} strokeWidth={1.5} strokeDasharray="4 4" />
      {map.image && <path d={map.runs} {...line} stroke="#fff" strokeWidth={6} opacity={0.85} />}
      <path d={map.runs} {...line} stroke="#e0341b" strokeWidth={3} />
    </svg>
  );
}
