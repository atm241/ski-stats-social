import type { DayMap } from "@/lib/mountain/maps";

/** A day's track on its mountain's trail map: runs solid, lifts and climbs dashed. */
export function DayMapImage({ map, label }: { map: DayMap; label: string }) {
  const [x, y, w, h] = map.view;
  const side = Math.max(w, h) * 4; // covers a frame of any shape
  const [bx, by] = [x + w / 2 - side / 2, y + h / 2 - side / 2];
  const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" } as const;
  return (
    <svg viewBox={map.view.join(" ")} preserveAspectRatio="xMidYMid meet" className="h-full w-full" role="img" aria-label={label}>
      {/* a soft copy of the map where a narrow one doesn't fill the frame */}
      <rect x={bx} y={by} width={side} height={side} fill="#cfdbe6" />
      <image
        href={map.image.url}
        x={bx}
        y={by}
        width={side}
        height={side}
        preserveAspectRatio="xMidYMid slice"
        opacity={0.7}
        style={{ filter: `blur(${side / 200}px)` }}
      />
      <image href={map.image.url} width={map.image.width} height={map.image.height} />
      <path d={map.lifts} {...line} stroke="#3b4754" strokeWidth={1.5} strokeDasharray="4 4" />
      <path d={map.runs} {...line} stroke="#fff" strokeWidth={6} opacity={0.85} />
      <path d={map.runs} {...line} stroke="#cf3c1f" strokeWidth={3} />
    </svg>
  );
}
