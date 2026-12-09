"use client";

import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StoredTrack } from "@/lib/analysis/process";
import type { Segment } from "@/lib/analysis/types";
import { createProjector, type Projector } from "@/lib/mountain/map2d";
import { type Activity, buildTimeline, indexAt, type ReplayPoint } from "@/lib/mountain/replay";
import { mountainUrl } from "@/lib/mountain/source";
import { createTerrain } from "@/lib/mountain/terrain";
import type { MountainData } from "@/lib/mountain/types";
import { MapModeToggle } from "./MapModePicker";
import { MountainMap2D } from "./MountainMap2D";
import type { ReplayCompanion } from "./ReplayViewer";

const FT = 3.28084;
const SPEEDS = [1, 2, 4];
const LENGTHS_MIN = [1, 3, 5];
const TRAIL: Record<Activity, string> = { run: "#ff4f8b", lift: "#a78bfa", skin: "#fbbf24", drive: "#8a90a0", idle: "#8a90a0" };
const COMPANION_COLORS = ["#ff7a59", "#a78bfa", "#34d399", "#fbbf24"];

type Rider = { displayName: string; kit?: { jacket?: string } };
interface Hud {
  clock: string;
  label: string;
  color: string;
  verticalFt: number;
  run: number;
  runs: number;
}

/** Projected 2D timeline: screen point per replay point, plus a prefix-sliceable path string. */
function project2D(points: ReplayPoint[], proj: Projector, toLonLat: (x: number, z: number) => [number, number]) {
  const xy = points.map((p) => proj.project(...toLonLat(p.x, p.z)));
  let d = "";
  const ends: number[] = [];
  xy.forEach(([x, y], i) => {
    d += `${i ? "L" : "M"}${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
    ends.push(d.length);
  });
  // one path per stretch of the same activity, for the faded full-day trace
  const spans: { color: string; d: string }[] = [];
  let start = 0;
  for (let i = 1; i <= points.length; i++) {
    if (i === points.length || points[i].activity !== points[start].activity) {
      const seg = xy.slice(start, Math.min(points.length, i + 1));
      if (seg.length > 1) spans.push({ color: TRAIL[points[start].activity], d: seg.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("") });
      start = i;
    }
  }
  return { xy, d, ends, spans };
}

/** Zero-WebGL ski-day replay: an animated dot over the SVG trail map with scrubber, speed and HUD. */
export function ReplayViewer2D({
  slug,
  track,
  segments,
  timeZone,
  rider,
  companions,
  ghost,
}: {
  slug: string;
  track: StoredTrack;
  segments: Segment[];
  timeZone: string;
  rider: Rider;
  companions?: ReplayCompanion[];
  ghost?: unknown;
}) {
  const [data, setData] = useState<MountainData | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [lengthMin, setLengthMin] = useState(3);
  const [progress, setProgress] = useState(0);
  const [hud, setHud] = useState<Hud | null>(null);

  useEffect(() => {
    let disposed = false;
    fetch(mountainUrl(slug))
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<MountainData>;
      })
      .then((d) => !disposed && setData(d))
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
    };
  }, [slug]);

  const model = useMemo(() => {
    if (!data) return null;
    const terrain = createTerrain(data);
    const tl = buildTimeline(track, segments, terrain, data);
    if (tl.points.length < 2) return null;
    const proj = createProjector(data.bbox);
    const main = project2D(tl.points, proj, terrain.toLonLat);
    const runNo: number[] = [];
    let runs = 0;
    tl.points.forEach((pt, i) => {
      if (pt.activity === "run" && (i === 0 || tl.points[i - 1].segment !== pt.segment)) runs++;
      runNo.push(runs);
    });
    const crew = (companions ?? []).map((c, k) => {
      const pts = buildTimeline(c.track, c.segments, terrain, data).points;
      return { pts, xy: project2D(pts, proj, terrain.toLonLat).xy, color: c.rider.kit?.jacket ?? COMPANION_COLORS[k % COMPANION_COLORS.length], name: c.rider.displayName };
    });
    return { tl, main, runNo, runs, crew };
  }, [data, track, segments, companions]);

  const dotRef = useRef<SVGGElement>(null);
  const playedRef = useRef<SVGPathElement>(null);
  const casingRef = useRef<SVGPathElement>(null);
  const crewRefs = useRef<(SVGGElement | null)[]>([]);
  const state = useRef({ playhead: 0, playing: true, speed: 1, lengthS: 180, hudTimer: 0, forceHud: true });

  useEffect(() => {
    if (!model) return;
    const { tl, main, runNo, runs, crew } = model;
    const pts = tl.points;
    const n = pts.length;
    const clockFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
    const st = state.current;
    st.forceHud = true;

    const clockAt = (P: ReplayPoint[], t: number) => {
      let lo = 0;
      let hi = P.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (P[mid].t <= t) lo = mid;
        else hi = mid - 1;
      }
      const b = Math.min(lo + 1, P.length - 1);
      const f = P[b].t > P[lo].t ? Math.max(0, Math.min(1, (t - P[lo].t) / (P[b].t - P[lo].t))) : 0;
      return { lo, b, f };
    };

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (st.playing) {
        st.playhead = Math.min(tl.rawLength, st.playhead + dt * (tl.rawLength / st.lengthS) * st.speed);
        if (st.playhead >= tl.rawLength) {
          st.playing = false;
          setPlaying(false);
          st.forceHud = true;
        }
      }
      const i = indexAt(pts, st.playhead);
      const a = pts[i];
      const bi = Math.min(i + 1, n - 1);
      const b = pts[bi];
      const f = b.p > a.p ? Math.min(1, (st.playhead - a.p) / (b.p - a.p)) : 0;
      const x = main.xy[i][0] + (main.xy[bi][0] - main.xy[i][0]) * f;
      const y = main.xy[i][1] + (main.xy[bi][1] - main.xy[i][1]) * f;
      dotRef.current?.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
      const clock = a.t + (b.t - a.t) * f;
      crew.forEach((c, k) => {
        const el = crewRefs.current[k];
        if (!el) return;
        const on = c.pts.length > 1 && clock >= c.pts[0].t && clock <= c.pts[c.pts.length - 1].t;
        el.setAttribute("visibility", on ? "visible" : "hidden");
        if (!on) return;
        const s = clockAt(c.pts, clock);
        const cx = c.xy[s.lo][0] + (c.xy[s.b][0] - c.xy[s.lo][0]) * s.f;
        const cy = c.xy[s.lo][1] + (c.xy[s.b][1] - c.xy[s.lo][1]) * s.f;
        el.setAttribute("transform", `translate(${cx.toFixed(2)} ${cy.toFixed(2)})`);
      });

      st.hudTimer -= dt;
      if (st.hudTimer <= 0 || st.forceHud) {
        st.hudTimer = 0.12;
        st.forceHud = false;
        const played = main.d.slice(0, main.ends[i]) + `L${x.toFixed(1)} ${y.toFixed(1)}`;
        playedRef.current?.setAttribute("d", played);
        casingRef.current?.setAttribute("d", played);
        const label =
          a.activity === "run"
            ? `Skiing ${a.place ?? "a run"}`
            : a.activity === "lift"
              ? `Riding ${a.place ?? "the lift"}`
              : a.activity === "skin"
                ? "Climbing under your own power"
                : a.activity === "drive"
                  ? "Car ride"
                  : i === 0
                    ? "Getting ready"
                    : "Catching a breather";
        setHud({ clock: clockFmt.format(a.t), label, color: TRAIL[a.activity], verticalFt: Math.round(a.verticalM * FT), run: runNo[i], runs });
        setProgress(st.playhead / tl.rawLength);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [model, timeZone]);

  const overlay = useCallback(
    (_proj: Projector, upp: number) =>
      model && (
        <g pointerEvents="none">
          {model.main.spans.map((s, k) => (
            <path key={k} d={s.d} fill="none" stroke={s.color} strokeOpacity={0.3} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          ))}
          {/* dark halo casing so the live GPS track pops off the shaded topo relief */}
          <path ref={casingRef} d="" fill="none" stroke="var(--color-bg, #090b10)" strokeOpacity={0.85} strokeWidth={6.4} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          <path ref={playedRef} d="" fill="none" stroke="var(--color-accent, #5cc8ff)" strokeWidth={3.2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          {model.crew.map((c, k) => (
            <g
              key={k}
              ref={(el) => {
                crewRefs.current[k] = el;
              }}
              visibility="hidden"
            >
              <circle r={5 * upp} fill={c.color} stroke="#090b10" strokeWidth={1.5 * upp} />
              <text x={8 * upp} y={3.5 * upp} fontSize={10 * upp} fill="#e8edf5" stroke="#090b10" strokeWidth={3 * upp} style={{ paintOrder: "stroke" }}>
                {c.name}
              </text>
            </g>
          ))}
          <g ref={dotRef}>
            <circle r={13 * upp} fill="var(--color-accent, #5cc8ff)" opacity={0.22}>
              <animate attributeName="r" values={`${9 * upp};${16 * upp};${9 * upp}`} dur="1.6s" repeatCount="indefinite" />
            </circle>
            <circle r={6.5 * upp} fill={rider.kit?.jacket ?? "#5cc8ff"} stroke="#ffffff" strokeWidth={2 * upp} />
            <text x={10 * upp} y={-8 * upp} fontSize={11 * upp} fontWeight={600} fill="#e8edf5" stroke="#090b10" strokeWidth={3 * upp} style={{ paintOrder: "stroke" }}>
              {rider.displayName}
            </text>
          </g>
        </g>
      ),
    [model, rider],
  );

  const togglePlay = () => {
    const st = state.current;
    if (!st.playing && model && st.playhead >= model.tl.rawLength) st.playhead = 0;
    st.playing = !st.playing;
    setPlaying(st.playing);
  };
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const total = lengthMin * 60;

  return (
    <div className="space-y-3">
      <div className="relative h-[68vh] min-h-[420px] w-full overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        {data && model ? (
          <MountainMap2D data={data} slug={slug} overlay={overlay} showLabels />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-soft">
            {failed || (data && !model) ? "Couldn't load the replay." : <span className="animate-pulse">Loading 2D replay…</span>}
          </div>
        )}
        {hud && (
          <div className="pointer-events-none absolute top-3 left-3 max-w-[calc(100%-5rem)] rounded-xl border border-white/10 bg-bg/80 px-4 py-3 shadow-xl backdrop-blur">
            <div className="num text-2xl font-semibold">{hud.clock}</div>
            <div className="mt-0.5 flex items-center gap-2 text-sm">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: hud.color }} aria-hidden /> <span className="truncate">{hud.label}</span>
            </div>
            <div className="num mt-1 text-xs text-ink-soft">
              {hud.verticalFt.toLocaleString()} ft · run {hud.run} of {hud.runs}
            </div>
            {!!ghost && <div className="mt-1.5 border-t border-white/10 pt-1.5 text-[11px] text-ink-faint">Ghost race plays in 3D mode.</div>}
          </div>
        )}
      </div>

      <div className="card flex flex-wrap items-center gap-2.5 p-3">
        <button type="button" className="btn-primary h-10 w-10 px-0! py-0!" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"} disabled={!model}>
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(progress * 1000)}
          onChange={(e) => {
            if (!model) return;
            state.current.playhead = (Number(e.target.value) / 1000) * model.tl.rawLength;
            state.current.forceHud = true;
          }}
          className="min-w-36 flex-1 accent-[#5cc8ff]"
          aria-label="Replay position"
          disabled={!model}
        />
        <span className="num w-24 text-sm text-ink-soft">
          {fmt((progress * total) / speed)} / {fmt(total / speed)}
        </span>
        <button
          type="button"
          className="btn-ghost px-3! py-1.5!"
          onClick={() => {
            const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
            setSpeed(next);
            state.current.speed = next;
          }}
          aria-label="Playback speed"
        >
          {speed}×
        </button>
        <label className="flex items-center gap-1.5 text-sm text-ink-soft">
          Length
          <select
            value={lengthMin}
            onChange={(e) => {
              const v = Number(e.target.value);
              setLengthMin(v);
              state.current.lengthS = v * 60;
            }}
            className="rounded-lg border border-line bg-raised px-2 py-1.5 text-ink"
          >
            {LENGTHS_MIN.map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto">
          <MapModeToggle variant="card" />
        </div>
      </div>
    </div>
  );
}
