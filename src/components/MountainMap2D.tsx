"use client";

import { Minus, Plus, Scan, X } from "lucide-react";
import Link from "next/link";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DIFFICULTY, difficultyOf } from "@/lib/mountain/difficulty";
import { bandOpacity, contourPaths, createProjector, elevationBands, pathD, type Projector, runColor2D } from "@/lib/mountain/map2d";
import type { MountainData } from "@/lib/mountain/types";
import type { MountainPin } from "./MountainViewer";

const FT = 3.28084;
const VB_W = 1000;
type View = { x: number; y: number; w: number; h: number };
type Callout = { index: number; x: number; y: number; sticky: boolean };

/**
 * Zero-WebGL interactive SVG trail map: topo contours from the elevation grid, runs coloured by
 * difficulty, dashed lifts, peaks, pins, pan / wheel / pinch zoom and a glass callout per trail.
 * `overlay` draws extra SVG (e.g. a 2D replay) in the same projected coordinates.
 */
export const MountainMap2D = memo(function MountainMap2D({
  data,
  slug,
  skiedRuns,
  mine = false,
  pins,
  showLabels = true,
  onSelectTrail,
  overlay,
  className = "",
}: {
  data: MountainData;
  slug?: string;
  skiedRuns?: Set<string>;
  /** highlight `skiedRuns` and fade the rest ("My runs") */
  mine?: boolean;
  pins?: MountainPin[];
  showLabels?: boolean;
  onSelectTrail?: (name: string) => void;
  overlay?: (proj: Projector, unitsPerPx: number) => ReactNode;
  className?: string;
}) {
  const proj = useMemo(() => createProjector(data.bbox, VB_W), [data.bbox]);
  const full = useMemo<View>(() => ({ x: 0, y: 0, w: proj.width, h: proj.height }), [proj]);
  const [view, setView] = useState<View>(full);
  const [prevFull, setPrevFull] = useState(full);
  if (prevFull !== full) {
    setPrevFull(full);
    setView(full);
  }
  const [box, setBox] = useState({ w: 900, h: 600 });
  const [callout, setCallout] = useState<Callout | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width || 900, h: e.contentRect.height || 600 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** viewBox units per screen pixel (preserveAspectRatio="meet") */
  const upp = Math.max(view.w / Math.max(1, box.w), view.h / Math.max(1, box.h));

  const toSvg = useCallback((clientX: number, clientY: number) => {
    const s = svg.current;
    const m = s?.getScreenCTM();
    if (!s || !m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }, []);

  const zoomAt = useCallback(
    (cx: number, cy: number, factor: number) =>
      setView((v) => {
        const w = Math.min(full.w * 1.2, Math.max(full.w / 14, v.w * factor));
        const k = w / v.w;
        const h = v.h * k;
        return { x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k, w, h };
      }),
    [full],
  );

  // wheel zoom needs a non-passive listener to stop the page scrolling
  useEffect(() => {
    const s = svg.current;
    if (!s) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = toSvg(e.clientX, e.clientY);
      if (p) zoomAt(p.x, p.y, Math.exp(e.deltaY * 0.0015));
    };
    s.addEventListener("wheel", onWheel, { passive: false });
    return () => s.removeEventListener("wheel", onWheel);
  }, [toSvg, zoomAt]);

  // pan (1 pointer) and pinch zoom (2 pointers)
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const pinchDist = useRef(0);
  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragged.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 1) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      if (!dragged.current && Math.hypot(dx, dy) < 2) return;
      if (!dragged.current) (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      dragged.current = true;
      setView((v) => ({ ...v, x: v.x - dx * upp, y: v.y - dy * upp }));
    } else if (pointers.current.size === 2) {
      dragged.current = true;
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = toSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (pinchDist.current > 0 && mid) zoomAt(mid.x, mid.y, pinchDist.current / d);
      pinchDist.current = d;
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinchDist.current = 0;
  };

  const local = (e: React.MouseEvent) => {
    const r = wrap.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  const contours = useMemo(() => contourPaths(data.grid, proj), [data.grid, proj]);
  const bands = useMemo(() => elevationBands(data.grid, proj, 7), [data.grid, proj]);
  const runPaths = useMemo(() => data.runs.map((r) => pathD(r.coords, proj)), [data.runs, proj]);
  const liftPaths = useMemo(() => data.lifts.map((l) => pathD(l.coords, proj)), [data.lifts, proj]);
  const parkPaths = useMemo(() => (data.parks ?? []).map((p) => pathD(p.coords, proj)), [data.parks, proj]);

  const fs = 11 * upp; // label font size: constant on screen
  const active = callout?.index ?? -1;

  const runsLayer = useMemo(
    () =>
      data.runs.map((r, i) => {
        const skied = !!r.name && !!skiedRuns?.has(r.name);
        const lit = mine ? skied : true;
        const isActive = i === active;
        return (
          <g key={r.id ?? i}>
            {isActive && (
              // contrasting casing so the selected trail pops off the shaded relief
              <path
                d={runPaths[i]}
                fill="none"
                stroke="var(--color-bg, #090b10)"
                strokeOpacity={0.9}
                strokeWidth={8}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            )}
            <path
              d={runPaths[i]}
              fill="none"
              stroke={isActive ? "#ffd36b" : runColor2D(r.difficulty)}
              strokeWidth={isActive ? 4.5 : mine && skied ? 3.6 : 2.2}
              strokeOpacity={isActive ? 1 : lit ? (mine ? 1 : 0.88) : 0.18}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              style={mine && skied ? { filter: "drop-shadow(0 0 3px rgba(255,255,255,0.45))" } : undefined}
            />
            <path
              d={runPaths[i]}
              fill="none"
              stroke="transparent"
              strokeWidth={16}
              vectorEffect="non-scaling-stroke"
              pointerEvents="stroke"
              className="cursor-pointer"
              onPointerEnter={(e) => setCallout((c) => (c?.sticky ? c : { index: i, ...local(e), sticky: false }))}
              onPointerLeave={() => setCallout((c) => (c?.sticky ? c : null))}
              onClick={(e) => {
                if (dragged.current) return;
                e.stopPropagation();
                setCallout({ index: i, ...local(e), sticky: true });
                if (r.name) onSelectTrail?.(r.name);
              }}
            />
          </g>
        );
      }),
    [data.runs, runPaths, skiedRuns, mine, active, onSelectTrail],
  );

  const midpoint = (coords: [number, number][]) => {
    const [lon, lat] = coords[Math.floor(coords.length / 2)] ?? coords[0] ?? [0, 0];
    return proj.project(lon, lat);
  };

  const run = active >= 0 ? data.runs[active] : null;
  const d = run ? DIFFICULTY[difficultyOf(run.difficulty)] : null;
  const href = run?.name ? `/mountains/${slug ?? data.slug}/runs/${encodeURIComponent(run.name)}` : null;

  return (
    <div ref={wrap} className={`relative h-full w-full overflow-hidden bg-surface ${className}`}>
      <svg
        ref={svg}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        className="absolute inset-0 h-full w-full touch-none select-none"
        role="img"
        aria-label={`${data.name} 2D trail map`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={() => !dragged.current && setCallout(null)}
      >
        <defs>
          <radialGradient id="gapr-map2d-snow" cx="50%" cy="35%" r="75%">
            <stop offset="0%" stopColor="#1f2a3a" />
            <stop offset="100%" stopColor="var(--color-surface, #10141b)" />
          </radialGradient>
        </defs>
        <rect x={0} y={0} width={proj.width} height={proj.height} fill="url(#gapr-map2d-snow)" stroke="var(--color-line, #222936)" vectorEffect="non-scaling-stroke" />
        {/* stepped hypsometric tiers: cumulative, so they brighten toward the summits (one path per tier) */}
        <g fill="var(--color-ink, #e8edf5)" stroke="none" pointerEvents="none" aria-hidden>
          {bands.map((b) => (
            <path key={b.tier} d={b.d} fillOpacity={bandOpacity(b.tier, bands.length)} />
          ))}
        </g>
        <g fill="none" stroke="#7f9cc4" vectorEffect="non-scaling-stroke" pointerEvents="none">
          {contours.map((c) => (
            <path key={c.level} d={c.d} strokeOpacity={c.major ? 0.3 : 0.13} strokeWidth={c.major ? 1 : 0.6} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
        <g pointerEvents="none">
          {parkPaths.map((p, i) => (
            <path key={i} d={p} fill="none" stroke="var(--color-orange-run, #fb923c)" strokeWidth={3} strokeOpacity={0.8} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
          ))}
        </g>
        <g>{runsLayer}</g>
        <g pointerEvents="none">
          {liftPaths.map((p, i) => (
            <path key={i} d={p} fill="none" stroke="var(--color-lift, #a78bfa)" strokeWidth={1.8} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
          ))}
        </g>
        {showLabels && (
          <g pointerEvents="none" fontFamily="inherit" style={{ paintOrder: "stroke" }} stroke="#090b10" strokeWidth={3 * upp} strokeLinejoin="round">
            {data.lifts.map((l, i) => {
              if (!l.name || l.coords.length < 2) return null;
              const [x, y] = midpoint(l.coords);
              return (
                <text key={`l${i}`} x={x} y={y} fontSize={fs * 0.9} fill="var(--color-lift, #a78bfa)" textAnchor="middle" dy={-4 * upp}>
                  {l.name}
                </text>
              );
            })}
            {data.peaks.map((p, i) => {
              const [x, y] = proj.project(p.coord[0], p.coord[1]);
              const s = 5 * upp;
              return (
                <g key={`p${i}`}>
                  <path d={`M${x} ${y - s}L${x + s} ${y + s * 0.7}L${x - s} ${y + s * 0.7}Z`} fill="#e8edf5" stroke="#090b10" strokeWidth={upp} />
                  <text x={x} y={y - s * 1.6} fontSize={fs} fontWeight={600} fill="#e8edf5" textAnchor="middle">
                    {p.name}
                    {p.ele != null && <tspan fill="#8b95a8" fontWeight={400}>{` ${Math.round(p.ele * FT).toLocaleString()}′`}</tspan>}
                  </text>
                </g>
              );
            })}
          </g>
        )}
        {!!pins?.length && (
          <g pointerEvents="none">
            {pins.map((p) => {
              const [x, y] = proj.project(p.lon, p.lat);
              return (
                <g key={p.id}>
                  <circle cx={x} cy={y} r={5 * upp} fill={p.color} stroke="#090b10" strokeWidth={1.5 * upp} />
                  <text x={x + 8 * upp} y={y + 3.5 * upp} fontSize={fs * 0.92} fill="#e8edf5" stroke="#090b10" strokeWidth={3 * upp} style={{ paintOrder: "stroke" }}>
                    {p.sub ? `${p.label} · ${p.sub}` : p.label}
                  </text>
                </g>
              );
            })}
          </g>
        )}
        {overlay?.(proj, upp)}
      </svg>

      {run && d && callout && (
        <div
          className={`absolute z-20 max-w-[16rem] rounded-xl border border-white/10 bg-bg/85 px-3 py-2 shadow-2xl backdrop-blur ${callout.sticky ? "" : "pointer-events-none"}`}
          style={{ left: Math.min(callout.x, box.w - 200), top: Math.max(8, callout.y), transform: "translate(12px, -110%)" }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-ink">{run.name ?? "Unnamed run"}</div>
              <div className="text-xs text-ink-soft">
                <span style={{ color: runColor2D(run.difficulty) }}>{d.symbol}</span> {d.label}
                {run.name && skiedRuns?.has(run.name) ? " · skied" : ""}
              </div>
            </div>
            {callout.sticky && (
              <button type="button" onClick={() => setCallout(null)} className="text-ink-faint hover:text-ink" aria-label="Close">
                <X size={13} aria-hidden />
              </button>
            )}
          </div>
          {callout.sticky && href && (
            <Link href={href} className="mt-1.5 inline-block text-xs font-medium text-accent hover:underline">
              Trail leaderboard →
            </Link>
          )}
        </div>
      )}

      <div className="absolute top-3 right-3 z-10 flex flex-col gap-1">
        {[
          { label: "Zoom in", icon: Plus, on: () => zoomAt(view.x + view.w / 2, view.y + view.h / 2, 1 / 1.4) },
          { label: "Zoom out", icon: Minus, on: () => zoomAt(view.x + view.w / 2, view.y + view.h / 2, 1.4) },
          { label: "Whole resort", icon: Scan, on: () => setView(full) },
        ].map(({ label, icon: Icon, on }) => (
          <button key={label} type="button" onClick={on} aria-label={label} title={label} className="rounded-lg border border-white/10 bg-bg/75 p-1.5 text-ink-soft backdrop-blur hover:text-ink">
            <Icon size={14} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
});
