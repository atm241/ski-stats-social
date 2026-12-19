"use client";

import { Check, Clock, Compass, Layers, Mountain, MapPin, Pause, PlusCircle, RotateCcw, RotateCw, Route, Search, SlidersHorizontal, Sparkles, Sun, Triangle, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Difficulty } from "./ui";
import { MapModeToggle } from "./MapModePicker";
import { MountainMap2D } from "./MountainMap2D";
import { useMapMode } from "@/lib/mapMode";
import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { LiftWaitSummary } from "@/lib/liftWaits";
import { waitForHour } from "@/lib/liftWaits";
import { mountainUrl } from "@/lib/mountain/source";
import { buildMountainScene, DIFFICULTY, type TerrainLayer } from "@/lib/mountain/buildScene";
import { formatSolarHour } from "@/lib/mountain/solar";
import { createStage, isMobileGpu, MOOD_LIST, MOODS, type MountainMood } from "@/lib/mountain/stage";
import type { MountainData } from "@/lib/mountain/types";
import { STORY_PIN_META, type StoryPinCategory } from "@/lib/storyPinsShared";

export interface MountainPin {
  id: string;
  lat: number;
  lon: number;
  label: string;
  sub?: string;
  color: string;
  kind: "pulse" | "line" | "crew" | "story";
}

type Hover = { x: number; y: number; title: string; sub: string } | null;
const LANDMARK_ICON: Record<string, LucideIcon> = { cliff: Mountain, park: Sparkles, pipe: Sparkles, peak: Triangle };
const GLASS_BTN = "inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-bg/90 px-2.5 py-1.5 text-xs text-ink transition-colors hover:bg-bg/95 md:bg-bg/75 md:backdrop-blur md:hover:bg-bg/90";
const GLASS_ON = GLASS_BTN.replace("border-white/10", "border-accent/70").replace("text-ink", "text-accent");
const MOBILE_ICON_BTN = "relative flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-bg/92 text-ink shadow-lg active:scale-95";
const SLOPE_KEY = [
  { label: "27°", color: "#f6d55c" },
  { label: "30°", color: "#f59e0b" },
  { label: "35°", color: "#ef4444" },
  { label: "40°", color: "#c026d3" },
  { label: "45°+", color: "#6d28d9" },
] as const;
const ASPECT_KEY = [
  { label: "N (cold)", color: "#3b82f6" },
  { label: "E (AM sun)", color: "#14b8a6" },
  { label: "S (solar)", color: "#f97316" },
  { label: "W (PM sun)", color: "#a855f7" },
] as const;
const LITE_LEGEND = [
  ["Green", "#34d399"],
  ["Blue", "#3b82f6"],
  ["Black", "#e5e7eb"],
  ["Extreme / park", "#fb923c"],
] as const;
const FT = 3.28084;
const SUN_GRADIENT = "linear-gradient(90deg, #3b4b75 0%, #f59e6b 18%, #fde68a 50%, #ff7a59 80%, #1e2942 100%)";
const SUN_THUMB =
  "[&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-bg [&::-webkit-slider-thumb]:shadow-md " +
  "[&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-bg [&::-moz-range-track]:bg-transparent";

/**
 * Compact Sunrise → Night solar scrubber (6:00–20:00, quarter-hour steps) over a dawn-to-dusk gradient
 * track, with a live clock readout and an Auto reset back to mood lighting. Renders nothing when
 * `hour` is null (auto lighting).
 */
export function SunTimeSlider({ hour, onChange }: { hour: number | null; onChange: (hour: number | null) => void }) {
  if (hour === null) return null;
  return (
    <div className="pointer-events-auto mx-auto flex w-full max-w-md items-center gap-2.5 rounded-xl border border-white/15 bg-bg/92 px-3 py-1.5 text-xs shadow-xl md:bg-bg/85 md:backdrop-blur">
      <Sun size={13} className="shrink-0 text-warn" aria-hidden />
      <span className="num w-16 shrink-0 font-mono font-semibold text-ink tabular-nums">{formatSolarHour(hour)}</span>
      <input
        type="range"
        min={6}
        max={20}
        step={0.25}
        value={hour}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Sun time of day, sunrise to night"
        aria-valuetext={formatSolarHour(hour)}
        className={`h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full ${SUN_THUMB}`}
        style={{ background: SUN_GRADIENT }}
      />
      <button type="button" onClick={() => onChange(null)} title="Back to auto / live lighting" className="shrink-0 rounded-md border border-white/10 px-1.5 py-0.5 text-[11px] text-ink-soft hover:text-ink">
        Auto
      </button>
    </div>
  );
}

interface MountainViewerProps {
  slug: string;
  skiedRuns?: string[];
  initialMine?: boolean;
  initialMood?: MountainMood;
  liftWaits?: LiftWaitSummary[];
  pins?: MountainPin[];
  canDropPin?: boolean;
}

/**
 * `skiedRuns`: runs to highlight for the "My runs" / trip conquest overlay and hover ticks.
 * In 2D Lite mode no Three.js scene or WebGL context is created: the JSON is fetched once and drawn as SVG.
 */
export function MountainViewer(props: MountainViewerProps) {
  const [mode] = useMapMode();
  return mode === "lite" ? <MountainViewerLite {...props} /> : <MountainViewer3D {...props} />;
}

function MountainViewerLite({ slug, skiedRuns, initialMine = false, pins }: MountainViewerProps) {
  const [data, setData] = useState<MountainData | null>(null);
  const [failed, setFailed] = useState(false);
  const [mine, setMine] = useState(initialMine && !!skiedRuns?.length);
  const [labels, setLabels] = useState(true);
  const [showPins, setShowPins] = useState(true);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const skied = useMemo(() => new Set(skiedRuns ?? []), [skiedRuns]);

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

  return (
    <div className="relative h-[72vh] min-h-[420px] overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      {data ? (
        <MountainMap2D data={data} slug={slug} skiedRuns={skied} mine={mine} pins={showPins ? pins : undefined} showLabels={labels} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-soft">
          {failed ? "Couldn't load this mountain." : <span className="animate-pulse">Drawing the trail map…</span>}
        </div>
      )}
      <div className="pointer-events-none absolute top-3 left-3 hidden max-w-[calc(100%-4rem)] flex-wrap gap-3 rounded-lg border border-white/10 bg-bg/75 px-3 py-1.5 text-xs text-ink-soft backdrop-blur md:flex">
        {LITE_LEGEND.map(([label, color]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3 rounded" style={{ background: color }} aria-hidden /> {label}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 border-t-2 border-dashed" style={{ borderColor: "var(--color-lift)" }} aria-hidden /> Lifts
        </span>
      </div>
      <button
        type="button"
        onClick={() => setMobileSheetOpen(true)}
        aria-label="Map controls"
        className={`${MOBILE_ICON_BTN} absolute top-3 left-3 z-20 md:hidden`}
      >
        <SlidersHorizontal size={18} aria-hidden />
      </button>
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 hidden flex-wrap items-center justify-end gap-1.5 md:flex">
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          <MapModeToggle />
          {!!pins?.length && (
            <button type="button" onClick={() => setShowPins((v) => !v)} className={showPins ? GLASS_ON : GLASS_BTN} aria-pressed={showPins}>
              <MapPin size={13} aria-hidden /> Pins ({pins.length})
            </button>
          )}
          {!!skiedRuns?.length && (
            <button type="button" onClick={() => setMine((v) => !v)} className={mine ? GLASS_ON : GLASS_BTN} aria-pressed={mine}>
              <Check size={13} aria-hidden /> My runs
            </button>
          )}
          <button type="button" onClick={() => setLabels((v) => !v)} className={GLASS_BTN} aria-pressed={labels}>
            {labels ? "Hide labels" : "Show labels"}
          </button>
        </div>
      </div>

      {mobileSheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:hidden" role="dialog" aria-modal="true" aria-label="Map controls">
          <button type="button" className="fixed inset-0 bg-black/55" aria-label="Close map controls" onClick={() => setMobileSheetOpen(false)} />
          <div className="relative z-10 flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-white/15 bg-bg pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/20" aria-hidden />
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <span className="text-sm font-semibold text-ink">Map Controls</span>
              <div className="flex items-center gap-2">
                <MapModeToggle variant="card" />
                <button type="button" onClick={() => setMobileSheetOpen(false)} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:text-ink">
                  <X size={16} aria-hidden />
                </button>
              </div>
            </div>
            <div className="space-y-4 overflow-y-auto px-4 py-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLabels((v) => !v)}
                  aria-pressed={labels}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium ${labels ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                >
                  {labels ? "Labels: On" : "Labels: Off"}
                </button>
                {!!pins?.length && (
                  <button
                    type="button"
                    onClick={() => setShowPins((v) => !v)}
                    aria-pressed={showPins}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${showPins ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                  >
                    <MapPin size={13} aria-hidden /> Pins ({pins.length})
                  </button>
                )}
                {!!skiedRuns?.length && (
                  <button
                    type="button"
                    onClick={() => {
                      setMine((v) => !v);
                      setMobileSheetOpen(false);
                    }}
                    aria-pressed={mine}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${mine ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                  >
                    <Check size={13} aria-hidden /> My runs
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-3 border-t border-white/10 pt-3 text-xs text-ink-soft">
                {LITE_LEGEND.map(([label, color]) => (
                  <span key={label} className="flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-3 rounded" style={{ background: color }} aria-hidden /> {label}
                  </span>
                ))}
                <span className="flex items-center gap-1.5">
                  <span className="inline-block w-3 border-t-2 border-dashed" style={{ borderColor: "var(--color-lift)" }} aria-hidden /> Lifts
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MountainViewer3D({ slug, skiedRuns, initialMine = false, initialMood = "bluebird", liftWaits, pins, canDropPin = false }: MountainViewerProps) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [contextLost, setContextLost] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [hover, setHover] = useState<Hover>(null);
  const [spin, setSpin] = useState(true);
  const [labels, setLabels] = useState(true);
  const [trails, setTrails] = useState(true);
  const [mine, setMine] = useState(initialMine && !!skiedRuns?.length);
  const [mood, setMood] = useState<MountainMood>(initialMood);
  const [terrainLayer, setTerrainLayer] = useState<TerrainLayer>("snow");
  const [sunHour, setSunHour] = useState<number | null>(null);
  const initialMoodRef = useRef(initialMood);
  const [showWaits, setShowWaits] = useState(false);
  const [waitHour, setWaitHour] = useState<number | null>(null);
  const [showPins, setShowPins] = useState(true);
  const [dropPinMode, setDropPinMode] = useState(false);
  const dropPinModeRef = useRef(false);
  useEffect(() => {
    dropPinModeRef.current = dropPinMode;
  }, [dropPinMode]);
  const [draftPin, setDraftPin] = useState<{ lat: number; lon: number; eleM: number } | null>(null);
  const [pinTitle, setPinTitle] = useState("");
  const [pinBody, setPinBody] = useState("");
  const [pinCat, setPinCat] = useState<StoryPinCategory>("powder");
  const [pinVis, setPinVis] = useState<"public" | "friends" | "private">("public");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinErr, setPinErr] = useState<string | null>(null);
  const [localPins, setLocalPins] = useState<MountainPin[]>([]);
  const allPins = [...(pins ?? []), ...localPins];
  const waitsRef = useRef(liftWaits ?? []);
  useEffect(() => {
    waitsRef.current = liftWaits ?? [];
  }, [liftWaits]);
  const pinsRef = useRef(pins ?? []);
  useEffect(() => {
    pinsRef.current = pins ?? [];
  }, [pins]);
  const skied = useRef(new Set<string>());
  useEffect(() => {
    skied.current = new Set(skiedRuns ?? []);
  }, [skiedRuns]);
  const [landmarks, setLandmarks] = useState<{ name: string; kind: string }[]>([]);
  const [lines, setLines] = useState<{ name: string; difficulty: string; pitchDeg?: number; aspect?: string }[]>([]);
  const [lineNames, setLineNames] = useState(true);
  const [linesOpen, setLinesOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(-1);
  const api = useRef<{
    setSpin: (v: boolean) => void;
    setLabels: (v: boolean) => void;
    setTrails: (v: boolean) => void;
    setMine: (v: boolean) => void;
    setLineNames: (v: boolean) => void;
    setMood: (m: MountainMood) => void;
    setTerrainLayer: (l: TerrainLayer) => void;
    setSunHour: (h: number | null) => void;
    setWaits: (show: boolean, hour: number | null) => void;
    setPins: (items: MountainPin[], visible: boolean) => void;
    pickLine: (i: number) => void;
    resetView: () => void;
    baseView: () => void;
    flyTo: (i: number) => void;
  } | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    fetch(mountainUrl(slug))
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<MountainData>;
      })
      .then((data) => {
        if (disposed) return;
        cleanup = mount(el, data);
        setStatus("ready");
      })
      .catch(() => !disposed && setStatus("error"));

    function mount(el: HTMLDivElement, data: MountainData) {
      const mobile = isMobileGpu();
      const built = buildMountainScene(data, { mobile, contours: true });
      const stage = createStage(el, built, {
        mobile,
        mood: initialMoodRef.current,
        continuous: false,
        onContextLost: () => setContextLost(true),
        onContextRestored: () => setContextLost(false),
      });
      const { renderer, camera, controls, peakLabels: labelGroup } = stage;
      // On mobile, render the hero frame and immediately settle to 0% idle GPU until the user orbits.
      controls.autoRotate = !mobile;
      if (mobile) setSpin(false);
      controls.autoRotateSpeed = 0.35;
      controls.addEventListener("start", () => setSpin(false));
      // Smooth camera flights to landmarks
      let flight: { from: THREE.Vector3; fromT: THREE.Vector3; to: THREE.Vector3; toT: THREE.Vector3; t: number } | null = null;
      const flyTo = (i: number) => {
        const v = built.landmarkViews[i];
        if (!v) return;
        controls.autoRotate = false;
        setSpin(false);
        flight = { from: camera.position.clone(), fromT: controls.target.clone(), to: v.position, toT: v.target, t: 0 };
        stage.requestRender();
      };
      controls.addEventListener("start", () => (flight = null));
      setLandmarks(built.landmarkViews.map(({ name, kind }) => ({ name, kind })));
      setLines(
        built.lines.map(({ name, difficulty, runIndex }) => ({
          name,
          difficulty,
          pitchDeg: built.runStats[runIndex]?.maxPitchDeg,
          aspect: built.runStats[runIndex]?.aspect,
        })),
      );

      // Picking a line: fly to it and keep it lit until another is picked
      const pickedMat = new THREE.MeshBasicMaterial({ color: "#5cc8ff", transparent: true, opacity: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5 });
      let pickedMesh: THREE.Mesh | null = null;
      const pickLine = (i: number) => {
        if (pickedMesh) {
          built.root.remove(pickedMesh);
          pickedMesh.geometry.dispose();
          pickedMesh = null;
        }
        const l = built.lines[i];
        if (!l) return;
        pickedMesh = new THREE.Mesh(built.runRibbon(l.runIndex), pickedMat);
        pickedMesh.renderOrder = 3;
        built.root.add(pickedMesh);
        controls.autoRotate = false;
        setSpin(false);
        flight = { from: camera.position.clone(), fromT: controls.target.clone(), to: l.view.position, toT: l.view.target, t: 0 };
        stage.requestRender();
      };

      const baseView = () => {
        if (!built.baseView) return;
        camera.position.copy(built.baseView.position);
        controls.target.copy(built.baseView.target);
        controls.autoRotate = false;
        setSpin(false);
        controls.update();
        stage.requestRender();
      };

      // Hover: runs (ribbons) and lift stations
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const highlightMat = new THREE.MeshBasicMaterial({ color: "#ffd36b", transparent: true, opacity: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
      let highlight: THREE.Mesh | null = null;
      let highlighted = -1;
      const setHighlight = (runIndex: number) => {
        if (runIndex === highlighted) return;
        if (highlight) {
          built.root.remove(highlight);
          highlight.geometry.dispose();
          highlight = null;
        }
        highlighted = runIndex;
        if (runIndex >= 0) {
          highlight = new THREE.Mesh(built.runRibbon(runIndex), highlightMat);
          highlight.renderOrder = 2;
          built.root.add(highlight);
        }
        stage.requestRender();
      };
      let pending: PointerEvent | null = null;
      const onPointerMove = (e: PointerEvent) => {
        if (e.pointerType === "touch") return;
        pending = e;
        stage.requestRender();
      };
      const onPointerLeave = () => {
        pending = null;
        setHover(null);
        setHighlight(-1);
        stage.requestRender();
      };
      let downX = 0;
      let downY = 0;
      const onPointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };
      const onPointerUp = (e: PointerEvent) => {
        if (!dropPinModeRef.current) return;
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
        const r = renderer.domElement.getBoundingClientRect();
        pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        raycaster.setFromCamera(pointer, camera);
        const hit = raycaster.intersectObject(built.surfaceMesh, false)[0];
        if (!hit) return;
        const [lon, lat] = built.terrain.toLonLat(hit.point.x, hit.point.z);
        const eleM = Math.round(built.terrain.elevationAt(hit.point.x, hit.point.z));
        setDraftPin({ lat: +lat.toFixed(6), lon: +lon.toFixed(6), eleM });
        setPinErr(null);
      };
      renderer.domElement.addEventListener("pointermove", onPointerMove);
      renderer.domElement.addEventListener("pointerleave", onPointerLeave);
      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointerup", onPointerUp);

      const pick = (e: PointerEvent) => {
        const r = renderer.domElement.getBoundingClientRect();
        pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        raycaster.setFromCamera(pointer, camera);
        const hit = raycaster.intersectObjects([...built.runMeshes.filter((m) => m.visible), built.stations], false)[0];
        const at = { x: e.clientX - r.left, y: e.clientY - r.top };
        if (hit?.object === built.stations && hit.instanceId != null) {
          const lift = built.liftForStation[hit.instanceId];
          setHighlight(-1);
          setHover({ ...at, title: lift.name ?? "Lift", sub: lift.type === "gondola" ? "Gondola" : "Chairlift" });
        } else if (hit && hit.faceIndex != null) {
          const run = built.runForFace.get(hit.object as THREE.Mesh)?.[hit.faceIndex];
          if (run) {
            setHighlight(run.index);
            const d = DIFFICULTY[run.difficulty];
            const st = built.runStats[run.index];
            const meta = [
              `${d.symbol} ${d.label}`,
              st?.maxPitchDeg ? `${st.maxPitchDeg}° max · ${st.aspect}` : null,
              st?.verticalDropM ? `${Math.round(st.verticalDropM * FT).toLocaleString()} ft` : null,
              run.name && skied.current.has(run.name) ? "skied" : null,
            ].filter(Boolean);
            setHover({ ...at, title: run.name ?? "Unnamed run", sub: meta.join(" · ") });
          }
        } else {
          setHighlight(-1);
          setHover(null);
        }
      };

      stage.onFrame((dt) => {
        if (flight) {
          flight.t = Math.min(1, flight.t + dt / 1.6);
          const e = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (-2 * flight.t + 2) ** 3 / 2;
          camera.position.lerpVectors(flight.from, flight.to, e);
          controls.target.lerpVectors(flight.fromT, flight.toT, e);
          if (flight.t >= 1) flight = null;
          else stage.requestRender();
        }
        if (pending) {
          pick(pending);
          pending = null;
        }
      });

      // 3D Lift-Wait badges floating over lift base stations
      const waitGroup = new THREE.Group();
      waitGroup.visible = false;
      const waitBadges: { lift: string; div: HTMLDivElement; obj: CSS2DObject }[] = [];
      for (const b of built.liftBases) {
        const div = document.createElement("div");
        div.className = "rounded-full border border-white/15 bg-[#090b10]/90 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shadow-lg";
        const obj = new CSS2DObject(div);
        obj.position.copy(b.position).add(new THREE.Vector3(0, 48, 0));
        waitGroup.add(obj);
        waitBadges.push({ lift: b.name, div, obj });
      }
      stage.scene.add(waitGroup);
      const setWaits = (show: boolean, hour: number | null) => {
        waitGroup.visible = show;
        if (!show) {
          stage.requestRender();
          return;
        }
        const byName = new Map(waitsRef.current.map((w) => [w.lift, w]));
        for (const badge of waitBadges) {
          const summary = byName.get(badge.lift);
          const est = summary ? waitForHour(summary, hour, "all") : null;
          badge.obj.visible = !!est;
          if (!est) continue;
          const mins = est.medianS < 60 ? "<1m" : `${Math.round(est.medianS / 60)}m`;
          const color = est.medianS < 240 ? "#34d399" : est.medianS < 540 ? "#fbbf24" : "#f87171";
          badge.div.textContent = `${badge.lift} · ${mins}`;
          badge.div.style.color = color;
        }
        stage.requestRender();
      };

      // 3D contextual pins (48h Snow Pulses, Freeride Line Cards, and live Crew Radar avatars)
      const pinGroup = new THREE.Group();
      stage.scene.add(pinGroup);
      const setPins = (items: MountainPin[], visible: boolean) => {
        while (pinGroup.children.length) pinGroup.remove(pinGroup.children[0]);
        pinGroup.visible = visible && items.length > 0;
        if (!pinGroup.visible) {
          stage.requestRender();
          return;
        }
        const placed: { x: number; z: number }[] = [];
        for (const p of items) {
          const [rawX, rawZ] = built.terrain.toXZ(p.lon, p.lat);
          // Stagger overlapping pins at the same bowl/peak so badges never collide
          const overlapCount = placed.filter((o) => Math.hypot(o.x - rawX, o.z - rawZ) < 90).length;
          const x = rawX + overlapCount * 38;
          const z = rawZ + overlapCount * 22;
          placed.push({ x, z });
          const y = built.terrain.yAt(rawX, rawZ) + (p.kind === "crew" ? 44 : p.kind === "line" ? 56 : 34) + overlapCount * 28;
          const div = document.createElement("div");
          div.className =
            p.kind === "crew"
              ? "flex items-center gap-1.5 rounded-full border border-white/30 bg-[#090b10]/90 px-2.5 py-0.5 text-[11px] font-semibold text-white whitespace-nowrap shadow-xl"
              : "rounded-lg border border-white/15 bg-[#090b10]/90 px-2 py-0.5 text-[10px] font-medium text-[#e8edf5] whitespace-nowrap shadow-lg";
          const dot = document.createElement("span");
          dot.style.cssText = `display:inline-block;width:7px;height:7px;border-radius:9999px;background:${p.color};margin-right:4px;`;
          div.appendChild(dot);
          div.appendChild(document.createTextNode(p.sub ? `${p.label} · ${p.sub}` : p.label));
          const obj = new CSS2DObject(div);
          obj.position.set(x, y, z);
          pinGroup.add(obj);
        }
        stage.requestRender();
      };
      setPins(pinsRef.current, true);

      api.current = {
        setSpin: (v) => {
          controls.autoRotate = v;
          if (v) stage.requestRender();
        },
        setLabels: (v) => {
          labelGroup.visible = v;
          stage.requestRender();
        },
        setTrails: (v) => {
          built.runGroup.forEach((m) => (m.visible = v));
          stage.requestRender();
        },
        setLineNames: (v) => {
          stage.lineLabels.visible = v;
          stage.requestRender();
        },
        setMood: (m) => stage.setMood(m),
        setTerrainLayer: (l) => {
          built.setTerrainLayer(l);
          stage.requestRender();
        },
        setSunHour: (h) => stage.setSunHour(h),
        setWaits,
        setPins,
        pickLine,
        setMine: (v) => {
          const box = built.highlightRuns(v ? skied.current : null);
          stage.requestRender();
          if (!v || !box) return;
          // fly round to frame the runs you've skied, keeping the current viewing direction
          const target = box.getCenter(new THREE.Vector3());
          const size = box.getSize(new THREE.Vector3());
          const dir = camera.position.clone().sub(controls.target).normalize();
          controls.autoRotate = false;
          setSpin(false);
          flight = { from: camera.position.clone(), fromT: controls.target.clone(), to: target.clone().add(dir.multiplyScalar(Math.max(size.x, size.z) * 1.2 + 500)), toT: target, t: 0 };
        },
        resetView: () => {
          stage.homeView();
          setLabels(true);
          stage.requestRender();
        },
        baseView: () => {
          baseView();
          setLabels(false);
        },
        flyTo: (i) => {
          flyTo(i);
          setLabels(false);
        },
      };

      return () => {
        renderer.domElement.removeEventListener("pointermove", onPointerMove);
        renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        renderer.domElement.removeEventListener("pointerup", onPointerUp);
        setHighlight(-1);
        highlightMat.dispose();
        pickLine(-1);
        pickedMat.dispose();
        while (waitGroup.children.length) waitGroup.remove(waitGroup.children[0]);
        stage.scene.remove(waitGroup);
        while (pinGroup.children.length) pinGroup.remove(pinGroup.children[0]);
        stage.scene.remove(pinGroup);
        stage.dispose();
        api.current = null;
      };
    }

    return () => {
      disposed = true;
      cleanup();
    };
  }, [slug, reloadKey]);

  useEffect(() => {
    if (!mobileSheetOpen && !linesOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileSheetOpen(false);
        setLinesOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileSheetOpen, linesOpen]);

  useEffect(() => {
    api.current?.setSpin(spin);
  }, [spin]);
  useEffect(() => {
    api.current?.setLabels(labels);
  }, [labels]);
  useEffect(() => {
    api.current?.setTrails(trails);
  }, [trails]);
  useEffect(() => {
    api.current?.setMine(mine);
  }, [mine, status]);
  useEffect(() => {
    api.current?.setLineNames(lineNames);
  }, [lineNames, status]);
  useEffect(() => {
    if (sunHour === null) api.current?.setMood(mood);
  }, [mood, sunHour, status]);
  useEffect(() => {
    api.current?.setTerrainLayer(terrainLayer);
  }, [terrainLayer, status]);
  useEffect(() => {
    api.current?.setSunHour(sunHour);
  }, [sunHour, status]);
  useEffect(() => {
    api.current?.setWaits(showWaits, waitHour);
  }, [showWaits, waitHour, status]);
  useEffect(() => {
    api.current?.setPins(allPins, showPins);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins, localPins, showPins, status]);

  async function onSaveStoryPin(e: React.FormEvent) {
    e.preventDefault();
    if (!draftPin || !pinTitle.trim()) return;
    setPinBusy(true);
    setPinErr(null);
    const res = await fetch(`/api/mountains/${slug}/pins`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: pinTitle.trim(),
        body: pinBody.trim() || null,
        category: pinCat,
        visibility: pinVis,
        lat: draftPin.lat,
        lon: draftPin.lon,
        eleM: draftPin.eleM,
      }),
    });
    setPinBusy(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setPinErr(d.error ?? "Couldn't drop pin.");
      return;
    }
    const { pin } = (await res.json()) as { pin: { id: string; title: string; category: StoryPinCategory; lat: number; lon: number } };
    setLocalPins((prev) => [
      ...prev,
      {
        id: `s-${pin.id}`,
        lat: pin.lat,
        lon: pin.lon,
        label: pin.title,
        sub: STORY_PIN_META[pin.category].label,
        color: STORY_PIN_META[pin.category].color,
        kind: "story",
      },
    ]);
    setShowPins(true);
    setDraftPin(null);
    setDropPinMode(false);
    setPinTitle("");
    setPinBody("");
    router.refresh();
  }

  const q = query.trim().toLowerCase();
  const shownLines = lines.map((l, i) => ({ ...l, i })).filter((l) => !q || l.name.toLowerCase().includes(q));
  const hasActiveLayers = terrainLayer !== "snow" || sunHour !== null || showWaits || mine || dropPinMode || !trails || !labels;

  return (
    <div className="relative h-[72vh] min-h-[420px] overflow-hidden rounded-2xl border border-line bg-gradient-to-b from-[#4f8ad1] via-[#9bc8ec] to-[#eaf2fa] shadow-card">
      <div ref={host} className={`absolute inset-0 ${dropPinMode ? "cursor-crosshair" : ""}`} />

      {contextLost && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-bg/92 px-6 text-center">
          <p className="text-sm font-medium text-ink">3D paused by device memory</p>
          <p className="max-w-xs text-xs text-ink-soft">Reload the scene or switch to 2D Lite for lighter browsing.</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setContextLost(false);
                setStatus("loading");
                setReloadKey((k) => k + 1);
              }}
              className="btn-primary px-3! py-1.5! text-xs!"
            >
              <RotateCw size={13} aria-hidden /> Reload 3D
            </button>
            <MapModeToggle variant="card" />
          </div>
        </div>
      )}

      {dropPinMode && !draftPin && (
        <div className="pointer-events-auto absolute top-14 left-1/2 z-20 flex max-w-[calc(100%-5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-accent/50 bg-bg/95 py-1 pr-1.5 pl-3.5 text-xs font-medium text-accent shadow-xl">
          <span className="truncate">Tap anywhere on the 3D snow to drop a Story Pin</span>
          <button
            type="button"
            onClick={() => setDropPinMode(false)}
            className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[11px] text-ink hover:bg-white/10"
          >
            Cancel
          </button>
        </div>
      )}

      {draftPin && (
        <form
          onSubmit={onSaveStoryPin}
          className="absolute top-14 left-1/2 z-30 w-[min(92vw,360px)] -translate-x-1/2 space-y-3 rounded-xl border border-white/15 bg-bg/95 p-4 text-xs shadow-2xl backdrop-blur"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-ink">
              Drop 3D Story Pin · {Math.round(draftPin.eleM * FT).toLocaleString()} ft
            </span>
            <button type="button" onClick={() => setDraftPin(null)} className="text-ink-faint hover:text-ink" aria-label="Cancel pin">
              <X size={14} aria-hidden />
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {(Object.keys(STORY_PIN_META) as StoryPinCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setPinCat(cat)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] ${
                  pinCat === cat ? "border-accent/60 bg-accent/15 text-ink" : "border-white/10 bg-white/5 text-ink-soft hover:text-ink"
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: STORY_PIN_META[cat].color }} />
                {STORY_PIN_META[cat].label}
              </button>
            ))}
          </div>
          <input
            required
            autoFocus
            value={pinTitle}
            onChange={(e) => setPinTitle(e.target.value)}
            placeholder="Pin title (e.g. Jupiter Sunrise Bench)"
            maxLength={70}
            className="w-full rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs text-ink"
          />
          <textarea
            rows={2}
            value={pinBody}
            onChange={(e) => setPinBody(e.target.value)}
            placeholder={STORY_PIN_META[pinCat].hint}
            maxLength={260}
            className="w-full rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs text-ink"
          />
          <div className="flex items-center justify-between gap-2">
            <select
              value={pinVis}
              onChange={(e) => setPinVis(e.target.value as "public" | "friends" | "private")}
              className="rounded-lg border border-line bg-raised px-2 py-1 text-xs text-ink"
            >
              <option value="public">Public</option>
              <option value="friends">Crew only</option>
              <option value="private">Private stash</option>
            </select>
            <button type="submit" disabled={pinBusy || !pinTitle.trim()} className="btn-primary px-3! py-1! text-xs!">
              {pinBusy ? "Saving…" : "Drop pin"}
            </button>
          </div>
          {pinErr && <p className="text-bad">{pinErr}</p>}
        </form>
      )}

      {status !== "ready" && (
        <div className="absolute inset-0 flex items-center justify-center text-ink-soft">
          {status === "loading" ? (
            <span className="flex flex-col items-center gap-2">
              <span className="animate-pulse text-sm text-[#5d6678]">Building the mountain…</span>
              <MapModeToggle />
            </span>
          ) : (
            <span>Couldn&apos;t load this mountain.</span>
          )}
        </div>
      )}

      {hover && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-white/10 bg-bg/90 px-3 py-1.5 shadow-xl backdrop-blur"
          style={{ left: hover.x, top: hover.y, transform: "translate(12px, -110%)" }}
        >
          <div className="text-sm font-medium">{hover.title}</div>
          <div className="text-xs text-ink-soft">{hover.sub}</div>
        </div>
      )}

      {/* Desktop legends */}
      <div className="pointer-events-none absolute top-3 left-3 hidden flex-col gap-1.5 md:flex">
        <div className="flex flex-wrap gap-3 rounded-lg border border-white/10 bg-bg/75 px-3 py-1.5 text-xs text-ink-soft backdrop-blur">
          {(["easy", "intermediate", "advanced", "expert"] as const).map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <Difficulty level={k} size={9} />
              {DIFFICULTY[k].label}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-[#d8433b]" aria-hidden /> Lifts
          </span>
        </div>
        {terrainLayer === "slope" && (
          <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-white/10 bg-bg/80 px-3 py-1 text-[11px] text-ink-soft backdrop-blur">
            <span className="font-semibold text-ink">Slope °</span>
            {SLOPE_KEY.map((b) => (
              <span key={b.label} className="num flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: b.color }} /> {b.label}
              </span>
            ))}
          </div>
        )}
        {terrainLayer === "aspect" && (
          <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-white/10 bg-bg/80 px-3 py-1 text-[11px] text-ink-soft backdrop-blur">
            <span className="font-semibold text-ink">Aspect</span>
            {ASPECT_KEY.map((b) => (
              <span key={b.label} className="flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: b.color }} /> {b.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Mobile active-layer legend pill (hidden on default snow layer) */}
      {terrainLayer !== "snow" && (
        <div className="pointer-events-auto absolute top-3 left-3 z-20 flex max-w-[calc(100%-4.5rem)] flex-wrap items-center gap-2 rounded-xl border border-white/15 bg-bg/92 py-1 pr-1.5 pl-2.5 text-[11px] text-ink-soft shadow-lg md:hidden">
          <span className="font-semibold text-ink">{terrainLayer === "slope" ? "Slope °" : "Aspect"}</span>
          {(terrainLayer === "slope" ? SLOPE_KEY : ASPECT_KEY).map((b) => (
            <span key={b.label} className="num flex items-center gap-1">
              <span className={`inline-block h-2 w-2 ${terrainLayer === "slope" ? "rounded-sm" : "rounded-full"}`} style={{ background: b.color }} />
              {b.label}
            </span>
          ))}
          <button
            type="button"
            onClick={() => setTerrainLayer("snow")}
            aria-label="Back to snow layer"
            className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-ink"
          >
            <X size={11} aria-hidden />
          </button>
        </div>
      )}

      {/* Desktop landmarks */}
      {status === "ready" && landmarks.length > 0 && (
        <div className="absolute top-3 right-3 hidden max-w-[55%] flex-wrap justify-end gap-1.5 md:flex">
          {landmarks.map((l, i) => (
            <button key={l.name} type="button" onClick={() => api.current?.flyTo(i)} className={GLASS_BTN}>
              {(() => {
                const Icon = LANDMARK_ICON[l.kind] ?? MapPin;
                return <Icon size={13} className="text-accent" aria-hidden />;
              })()}
              {l.name}
            </button>
          ))}
        </div>
      )}

      {/* Mobile compact floating icon rail */}
      {status === "ready" && (
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileSheetOpen(true)}
            aria-label="Map controls"
            className={MOBILE_ICON_BTN}
          >
            <SlidersHorizontal size={18} aria-hidden />
            {hasActiveLayers && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-accent" aria-hidden />}
          </button>
          {lines.length > 0 && (
            <button
              type="button"
              onClick={() => setLinesOpen(true)}
              aria-label="Search named lines"
              className={`${MOBILE_ICON_BTN} ${picked >= 0 ? "border-accent/70 text-accent" : ""}`}
            >
              <Search size={18} aria-hidden />
            </button>
          )}
          <button
            type="button"
            onClick={() => api.current?.resetView()}
            aria-label="Reset camera view"
            className={MOBILE_ICON_BTN}
          >
            <RotateCcw size={18} aria-hidden />
          </button>
        </div>
      )}

      {/* Desktop Named lines side panel */}
      {status === "ready" && linesOpen && (
        <div className="absolute top-14 left-3 z-20 hidden max-h-[calc(100%-8rem)] w-72 flex-col overflow-hidden rounded-xl border border-white/10 bg-bg/90 shadow-2xl backdrop-blur md:flex">
          <div className="border-b border-white/10 p-3">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-sm font-medium">Named lines</span>
              <span className="num text-xs text-ink-faint">{lines.length}</span>
            </div>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search Chimney, Corbet's…" className="input py-1.5 text-sm" aria-label="Search lines" />
            <label className="mt-2 flex items-center gap-2 text-xs text-ink-soft">
              <input type="checkbox" checked={lineNames} onChange={(e) => setLineNames(e.target.checked)} /> Show names on the map as you zoom in
            </label>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto py-1 text-sm">
            {shownLines.map((l) => (
              <li key={l.name}>
                <button
                  type="button"
                  onClick={() => {
                    setPicked(l.i);
                    api.current?.pickLine(l.i);
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-white/5 ${picked === l.i ? "text-accent" : ""}`}
                >
                  <span className="w-5 shrink-0 text-center text-[11px] text-ink-faint">{DIFFICULTY[l.difficulty]?.symbol}</span>
                  <span className="min-w-0 flex-1 truncate">{l.name}</span>
                  <span className="num shrink-0 text-[11px] text-ink-faint">
                    {l.pitchDeg ? `${l.pitchDeg}° ${l.aspect}` : DIFFICULTY[l.difficulty]?.label}
                  </span>
                </button>
              </li>
            ))}
            {!shownLines.length && <li className="px-3 py-2 text-ink-faint">No line by that name on this map.</li>}
          </ul>
          <p className="border-t border-white/10 px-3 py-2 text-[11px] text-ink-faint">Names and lines from OpenStreetMap mappers, usually locals.</p>
        </div>
      )}

      {status === "ready" && (
        <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex flex-col gap-2">
          {showWaits && !!liftWaits?.length && (
            <div className="pointer-events-auto mx-auto flex items-center gap-1.5 rounded-xl border border-white/15 bg-bg/92 py-1 pr-1.5 pl-3 text-xs text-ink shadow-xl md:hidden">
              <Clock size={12} className="shrink-0 text-accent" aria-hidden />
              <span>Lift waits:</span>
              <select
                value={waitHour ?? ""}
                onChange={(e) => setWaitHour(e.target.value ? Number(e.target.value) : null)}
                aria-label="Lift wait hour"
                className="rounded-md bg-white/10 px-2 py-0.5 text-xs text-ink"
              >
                <option value="">All day</option>
                {[9, 10, 11, 12, 13, 14, 15].map((h) => (
                  <option key={h} value={h}>
                    {h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowWaits(false)}
                aria-label="Hide lift waits"
                className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-md text-ink-soft hover:text-ink"
              >
                <X size={12} aria-hidden />
              </button>
            </div>
          )}

          <SunTimeSlider hour={sunHour} onChange={setSunHour} />

          <div className="hidden flex-wrap items-end justify-between gap-2 md:flex">
            <p className="hidden rounded-lg border border-white/10 bg-bg/75 px-3 py-1.5 text-xs text-ink-soft backdrop-blur 2xl:block">
              Drag to orbit · scroll to zoom · hover a run
            </p>
            <div className="pointer-events-auto ml-auto flex flex-wrap items-center justify-end gap-1.5">
              <MapModeToggle />
              {/* X-Ray Terrain Studio: Snow / Slope° / Aspect */}
              <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/10 bg-bg/75 p-1 backdrop-blur" role="group" aria-label="Terrain layer">
                {(
                  [
                    { id: "snow", label: "Snow", icon: Layers },
                    { id: "slope", label: "Slope °", icon: Triangle },
                    { id: "aspect", label: "Aspect", icon: Compass },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTerrainLayer(id)}
                    aria-pressed={terrainLayer === id}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors ${terrainLayer === id ? "bg-white/15 text-ink" : "text-ink-soft hover:text-ink"}`}
                  >
                    <Icon size={12} aria-hidden />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSunHour((h) => (h === null ? 10.5 : null))}
                className={sunHour !== null ? GLASS_BTN.replace("border-white/10", "border-amber-400/70").replace("text-ink", "text-amber-300") : GLASS_BTN}
                aria-pressed={sunHour !== null}
              >
                <Sun size={13} aria-hidden /> {sunHour !== null ? formatSolarHour(sunHour) : "Sun"}
              </button>
              <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-bg/75 p-1 backdrop-blur" role="group" aria-label="Lighting mood">
                {MOOD_LIST.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setSunHour(null);
                      setMood(m);
                    }}
                    aria-pressed={sunHour === null && mood === m}
                    title={MOODS[m].label}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${sunHour === null && mood === m ? "bg-white/15 text-ink" : "text-ink-soft hover:text-ink"}`}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ background: MOODS[m].swatch }} aria-hidden />
                    <span className="hidden lg:inline">{MOODS[m].label}</span>
                  </button>
                ))}
              </div>
              {canDropPin && (
                <button
                  type="button"
                  onClick={() => {
                    setDropPinMode((v) => !v);
                    setDraftPin(null);
                  }}
                  className={dropPinMode ? GLASS_BTN.replace("border-white/10", "border-accent/70").replace("text-ink", "text-accent") : GLASS_BTN}
                  aria-pressed={dropPinMode}
                >
                  <PlusCircle size={13} aria-hidden /> {dropPinMode ? "Dropping pin…" : "Drop 3D pin"}
                </button>
              )}
              {!!allPins.length && (
                <button
                  type="button"
                  onClick={() => setShowPins((v) => !v)}
                  className={showPins ? GLASS_BTN.replace("border-white/10", "border-accent/70").replace("text-ink", "text-accent") : GLASS_BTN}
                  aria-pressed={showPins}
                >
                  <MapPin size={13} aria-hidden /> Pins ({allPins.length})
                </button>
              )}
              {!!liftWaits?.length && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowWaits((v) => !v)}
                    className={showWaits ? GLASS_BTN.replace("border-white/10", "border-accent/70").replace("text-ink", "text-accent") : GLASS_BTN}
                    aria-pressed={showWaits}
                  >
                    <Clock size={13} aria-hidden /> Lift waits
                  </button>
                  {showWaits && (
                    <select
                      value={waitHour ?? ""}
                      onChange={(e) => setWaitHour(e.target.value ? Number(e.target.value) : null)}
                      aria-label="Lift wait hour"
                      className="rounded-lg border border-white/10 bg-bg/85 px-2.5 py-1.5 text-xs text-ink backdrop-blur"
                    >
                      <option value="">All day</option>
                      {[9, 10, 11, 12, 13, 14, 15].map((h) => (
                        <option key={h} value={h}>
                          {h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              )}
              {lines.length > 0 && (
                <button type="button" onClick={() => setLinesOpen((v) => !v)} className={linesOpen ? GLASS_BTN.replace("border-white/10", "border-accent/70").replace("text-ink", "text-accent") : GLASS_BTN} aria-pressed={linesOpen}>
                  <Route size={13} aria-hidden /> Lines
                </button>
              )}
              <button type="button" onClick={() => setSpin((v) => !v)} className={GLASS_BTN} aria-pressed={spin}>
                {spin ? <Pause size={13} aria-hidden /> : <RotateCw size={13} aria-hidden />} Spin
              </button>
              {!!skiedRuns?.length && (
                <button type="button" onClick={() => setMine((v) => !v)} className={mine ? GLASS_BTN.replace("border-white/10", "border-accent/70").replace("text-ink", "text-accent") : GLASS_BTN} aria-pressed={mine}>
                  <Check size={13} aria-hidden /> My runs
                </button>
              )}
              <button type="button" onClick={() => setTrails((v) => !v)} className={GLASS_BTN} aria-pressed={trails}>
                {trails ? "Hide trails" : "Show trails"}
              </button>
              <button type="button" onClick={() => setLabels((v) => !v)} className={GLASS_BTN} aria-pressed={labels}>
                {labels ? "Hide peaks" : "Show peaks"}
              </button>
              <button type="button" onClick={() => api.current?.baseView()} className={GLASS_BTN}>
                Lift base
              </button>
              <button type="button" onClick={() => api.current?.resetView()} className={GLASS_BTN}>
                Whole resort
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Map Controls Slide-Up Bottom Sheet */}
      {status === "ready" && mobileSheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:hidden" role="dialog" aria-modal="true" aria-label="Map controls">
          <button type="button" className="fixed inset-0 bg-black/55" aria-label="Close map controls" onClick={() => setMobileSheetOpen(false)} />
          <div className="relative z-10 flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-white/15 bg-bg pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/20" aria-hidden />
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <span className="text-sm font-semibold text-ink">Map Controls</span>
              <div className="flex items-center gap-2">
                <MapModeToggle variant="card" />
                <button type="button" onClick={() => setMobileSheetOpen(false)} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:text-ink">
                  <X size={16} aria-hidden />
                </button>
              </div>
            </div>
            <div className="space-y-4 overflow-y-auto px-4 py-3">
              <section className="space-y-2">
                <h3 className="label text-[10px]">Terrain Layer</h3>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/10 bg-raised p-1" role="group" aria-label="Terrain layer">
                  {(
                    [
                      { id: "snow", label: "Snow", icon: Layers },
                      { id: "slope", label: "Slope °", icon: Triangle },
                      { id: "aspect", label: "Aspect", icon: Compass },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTerrainLayer(id)}
                      aria-pressed={terrainLayer === id}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium ${terrainLayer === id ? "bg-white/15 text-ink" : "text-ink-soft"}`}
                    >
                      <Icon size={13} aria-hidden /> {label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="label text-[10px]">Lighting &amp; Sun</h3>
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Lighting mood">
                  {MOOD_LIST.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setSunHour(null);
                        setMood(m);
                      }}
                      aria-pressed={sunHour === null && mood === m}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${sunHour === null && mood === m ? "border-accent/60 bg-accent/15 text-ink" : "border-white/10 bg-raised text-ink-soft"}`}
                    >
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: MOODS[m].swatch }} aria-hidden />
                      <span className="truncate">{MOODS[m].label}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (sunHour === null) {
                      setSunHour(10.5);
                      setMobileSheetOpen(false);
                    } else {
                      setSunHour(null);
                    }
                  }}
                  aria-pressed={sunHour !== null}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${sunHour !== null ? "border-amber-400/60 bg-amber-400/15 text-amber-300" : "border-white/10 bg-raised text-ink"}`}
                >
                  <Sun size={14} aria-hidden />
                  {sunHour !== null ? `Sun Time: ${formatSolarHour(sunHour)} (Tap to reset)` : "Sun Time Scrubber"}
                </button>
              </section>

              <section className="space-y-2">
                <h3 className="label text-[10px]">Overlays</h3>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTrails((v) => !v)}
                    aria-pressed={trails}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium ${trails ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                  >
                    {trails ? "Trails: On" : "Trails: Off"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLabels((v) => !v)}
                    aria-pressed={labels}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium ${labels ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                  >
                    {labels ? "Peak labels: On" : "Peak labels: Off"}
                  </button>
                  {lines.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setLineNames((v) => !v)}
                      aria-pressed={lineNames}
                      className={`rounded-xl border px-3 py-2 text-xs font-medium ${lineNames ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                    >
                      {lineNames ? "Line names: On" : "Line names: Off"}
                    </button>
                  )}
                  {!!skiedRuns?.length && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !mine;
                        setMine(next);
                        if (next) setMobileSheetOpen(false);
                      }}
                      aria-pressed={mine}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${mine ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                    >
                      <Check size={13} aria-hidden /> My runs
                    </button>
                  )}
                  {!!allPins.length && (
                    <button
                      type="button"
                      onClick={() => setShowPins((v) => !v)}
                      aria-pressed={showPins}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${showPins ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                    >
                      <MapPin size={13} aria-hidden /> Pins ({allPins.length})
                    </button>
                  )}
                  {!!liftWaits?.length && (
                    <button
                      type="button"
                      onClick={() => setShowWaits((v) => !v)}
                      aria-pressed={showWaits}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${showWaits ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                    >
                      <Clock size={13} aria-hidden /> Lift waits
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSpin((v) => !v)}
                    aria-pressed={spin}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${spin ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                  >
                    {spin ? <Pause size={13} aria-hidden /> : <RotateCw size={13} aria-hidden />} Auto-spin
                  </button>
                  {canDropPin && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !dropPinMode;
                        setDropPinMode(next);
                        setDraftPin(null);
                        if (next) setMobileSheetOpen(false);
                      }}
                      aria-pressed={dropPinMode}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${dropPinMode ? "border-accent/60 bg-accent/15 text-accent" : "border-white/10 bg-raised text-ink-soft"}`}
                    >
                      <PlusCircle size={13} aria-hidden /> {dropPinMode ? "Dropping pin…" : "Drop 3D pin"}
                    </button>
                  )}
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="label text-[10px]">Quick Views &amp; Landmarks</h3>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      api.current?.resetView();
                      setMobileSheetOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-raised px-3 py-1.5 text-xs text-ink"
                  >
                    <RotateCcw size={12} className="text-accent" aria-hidden /> Whole resort
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      api.current?.baseView();
                      setMobileSheetOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-raised px-3 py-1.5 text-xs text-ink"
                  >
                    Lift base
                  </button>
                  {landmarks.map((l, i) => {
                    const Icon = LANDMARK_ICON[l.kind] ?? MapPin;
                    return (
                      <button
                        key={l.name}
                        type="button"
                        onClick={() => {
                          api.current?.flyTo(i);
                          setMobileSheetOpen(false);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-raised px-3 py-1.5 text-xs text-ink"
                      >
                        <Icon size={12} className="text-accent" aria-hidden /> {l.name}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="border-t border-white/10 pt-3">
                <div className="flex flex-wrap gap-3 text-xs text-ink-soft">
                  {(["easy", "intermediate", "advanced", "expert"] as const).map((k) => (
                    <span key={k} className="flex items-center gap-1.5">
                      <Difficulty level={k} size={9} />
                      {DIFFICULTY[k].label}
                    </span>
                  ))}
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-sm bg-[#d8433b]" aria-hidden /> Lifts
                  </span>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Named Lines Slide-Up Bottom Sheet */}
      {status === "ready" && linesOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:hidden" role="dialog" aria-modal="true" aria-label="Named lines">
          <button type="button" className="fixed inset-0 bg-black/55" aria-label="Close named lines" onClick={() => setLinesOpen(false)} />
          <div className="relative z-10 flex max-h-[80dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-white/15 bg-bg pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/20" aria-hidden />
            <div className="border-b border-white/10 px-4 py-3">
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-semibold text-ink">Named lines</span>
                  <span className="num text-xs text-ink-faint">{lines.length}</span>
                </div>
                <button type="button" onClick={() => setLinesOpen(false)} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:text-ink">
                  <X size={16} aria-hidden />
                </button>
              </div>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search Chimney, Corbet's…" className="input py-1.5 text-sm" aria-label="Search lines" />
              <label className="mt-2 flex items-center gap-2 text-xs text-ink-soft">
                <input type="checkbox" checked={lineNames} onChange={(e) => setLineNames(e.target.checked)} /> Show names on map as you zoom in
              </label>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto py-1 text-sm">
              {shownLines.map((l) => (
                <li key={l.name}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicked(l.i);
                      api.current?.pickLine(l.i);
                      setLinesOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 px-4 py-2.5 text-left transition-colors hover:bg-white/5 ${picked === l.i ? "text-accent" : ""}`}
                  >
                    <span className="w-5 shrink-0 text-center text-[11px] text-ink-faint">{DIFFICULTY[l.difficulty]?.symbol}</span>
                    <span className="min-w-0 flex-1 truncate">{l.name}</span>
                    <span className="num shrink-0 text-[11px] text-ink-faint">
                      {l.pitchDeg ? `${l.pitchDeg}° ${l.aspect}` : DIFFICULTY[l.difficulty]?.label}
                    </span>
                  </button>
                </li>
              ))}
              {!shownLines.length && <li className="px-4 py-3 text-ink-faint">No line by that name on this map.</li>}
            </ul>
            <p className="border-t border-white/10 px-4 py-2 text-[11px] text-ink-faint">Names and lines from OpenStreetMap mappers, usually locals.</p>
          </div>
        </div>
      )}
    </div>
  );
}
