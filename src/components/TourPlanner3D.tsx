"use client";

import { AlertTriangle, Check, Compass, Download, HardDriveDownload, Layers, Lock, RotateCcw, RotateCw, Save, SlidersHorizontal, Sun, Trash2, Triangle, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { AvalancheCard } from "./AvalancheCard";
import { SunTimeSlider } from "./MountainViewer";
import { SafetyActions } from "./SafetyActions";
import { SectionTitle } from "./ui";
import type { AvalancheBulletin } from "@/lib/avalancheShared";
import { feet, miles } from "@/lib/format";
import { buildMountainScene, type TerrainLayer } from "@/lib/mountain/buildScene";
import { formatSolarHour } from "@/lib/mountain/solar";
import { mountainUrl } from "@/lib/mountain/source";
import { createStage, isMobileGpu } from "@/lib/mountain/stage";
import { loadRelief } from "@/lib/mountain/surface";
import { densify, type Terrain } from "@/lib/mountain/terrain";
import type { MountainData } from "@/lib/mountain/types";
import { analyzeTourWaypoints, tourToGpx, type TourPlanView, type TourWaypoint } from "@/lib/tourPlanner";

const OFFLINE_CACHE = "gapr-offline-mountains-v1";
const GLASS_BTN = "inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg/90 px-3 py-1.5 text-xs text-ink transition-colors hover:bg-bg/95 md:bg-bg/75 md:backdrop-blur md:hover:bg-bg/90";
const MOBILE_ICON_BTN = "relative flex h-10 w-10 items-center justify-center rounded-xl border border-line-strong bg-bg/92 text-ink shadow-lg active:scale-95";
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

function pitchColor(deg: number): string {
  if (deg >= 45) return "#6d28d9";
  if (deg >= 40) return "#c026d3";
  if (deg >= 35) return "#ef4444";
  if (deg >= 30) return "#f59e0b";
  if (deg >= 27) return "#f6d55c";
  return "#34d399";
}

const WP_START = "#34d399";
const WP_MID = "#5cc8ff";
const WP_END = "#f59e0b";

/** A, B, … Z, AA, AB … (spreadsheet-style) */
function waypointLetter(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function waypointColor(i: number, count: number): string {
  return i === 0 ? WP_START : i === count - 1 ? WP_END : WP_MID;
}

export function TourPlanner3D({
  mountainKey,
  dataUrl,
  initialData,
  signedIn,
  savedTours,
  avalanche = null,
}: {
  /** Key used for DB storage (e.g. "park-city" or "global:chamonix") */
  mountainKey: string;
  /** URL to fetch MountainData JSON from (defaults to prebuilt mountainUrl(mountainKey)) */
  dataUrl?: string;
  /** Optional already-loaded MountainData (used by the Global 3D Explorer) */
  initialData?: MountainData;
  signedIn: boolean;
  savedTours: TourPlanView[];
  /** Optional live NAC / USFS regional avalanche forecast bulletin */
  avalanche?: AvalancheBulletin | null;
}) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(initialData ? "ready" : "loading");
  const [contextLost, setContextLost] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [layer, setLayer] = useState<TerrainLayer>("slope");
  const [sunHour, setSunHour] = useState<number | null>(null);
  const [drawMode, setDrawMode] = useState(true);
  const [waypoints, setWaypoints] = useState<TourWaypoint[]>([]);
  /** waypoint hovered in the list, the profile or (via both) highlighted on the 3D pins */
  const [hoveredWaypointIdx, setHoveredWaypointIdx] = useState<number | null>(null);
  const [tourName, setTourName] = useState("");
  const [notes, setNotes] = useState("");
  const [visibility, setVisibility] = useState<"private" | "friends" | "public">("private");
  const [saving, setSaving] = useState(false);
  const [offlineSaved, setOfflineSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const drawRef = useRef(drawMode);
  useEffect(() => {
    drawRef.current = drawMode;
  }, [drawMode]);

  const api = useRef<{
    setLayer: (l: TerrainLayer) => void;
    setSunHour: (h: number | null) => void;
    setRoute: (wps: TourWaypoint[]) => void;
    highlightWaypoint: (idx: number | null) => void;
    resetView: () => void;
  } | null>(null);

  const resolvedUrl = dataUrl ?? mountainUrl(mountainKey);

  useEffect(() => {
    if (!waypoints.length) return;
    try {
      window.localStorage.setItem(`gapr.tour.draft.${mountainKey}`, JSON.stringify(waypoints));
    } catch {
      // ignore
    }
  }, [mountainKey, waypoints]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    const load = async (): Promise<MountainData> => {
      if (initialData) return initialData;
      // Check offline Cache Storage first if network fails!
      try {
        const res = await fetch(resolvedUrl);
        if (res.ok) return (await res.json()) as MountainData;
      } catch {
        // offline fallback below
      }
      if ("caches" in window) {
        const cache = await caches.open(OFFLINE_CACHE);
        const cached = await cache.match(resolvedUrl);
        if (cached) return (await cached.json()) as MountainData;
      }
      throw new Error("Mountain data unavailable");
    };

    load()
      .then(async (data) => [data, await loadRelief(data.slug)] as const)
      .then(([data, relief]) => {
        if (disposed) return relief?.dispose();
        cleanup = mount(el, data, relief);
        setStatus("ready");
        // Restore any saved offline draft waypoints for this mountain once loaded
        try {
          const raw = window.localStorage.getItem(`gapr.tour.draft.${mountainKey}`);
          if (raw) {
            const parsed = JSON.parse(raw) as TourWaypoint[];
            if (Array.isArray(parsed) && parsed.length > 0) setWaypoints((prev) => (prev.length ? prev : parsed));
          }
        } catch {
          // ignore storage errors
        }
      })
      .catch(() => !disposed && setStatus("error"));

    function mount(el: HTMLDivElement, data: MountainData, relief: THREE.Texture | null) {
      const mobile = isMobileGpu();
      const built = buildMountainScene(data, { mobile, relief });
      built.setTerrainLayer("slope");
      setTerrain(built.terrain);
      const stage = createStage(el, built, {
        mobile,
        continuous: false,
        onContextLost: () => setContextLost(true),
        onContextRestored: () => setContextLost(false),
      });
      const { renderer, camera, controls } = stage;
      controls.autoRotate = false;

      // 3D Route Ribbon & Waypoint Markers
      const routeGroup = new THREE.Group();
      stage.scene.add(routeGroup);
      const pinGeo = new THREE.SphereGeometry(14, 10, 8);
      const pinMatStart = new THREE.MeshBasicMaterial({ color: WP_START });
      const pinMatMid = new THREE.MeshBasicMaterial({ color: WP_MID });
      const pinMatEnd = new THREE.MeshBasicMaterial({ color: WP_END });
      let routeLine: Line2 | null = null;
      let routeLineGeo: LineGeometry | null = null;
      let routeLineMat: LineMaterial | null = null;
      // lettered pins: mesh + floating badge; highlighting only scales / restyles, never rebuilds
      let markers: { mesh: THREE.Mesh; badge: HTMLDivElement }[] = [];
      let highlighted: number | null = null;
      const highlightWaypoint = (idx: number | null) => {
        highlighted = idx;
        markers.forEach(({ mesh, badge }, k) => {
          const on = k === idx;
          mesh.scale.setScalar(on ? 1.8 : 1);
          badge.style.boxShadow = on ? "0 0 0 2px #ffffff, 0 0 14px rgba(255,255,255,0.75)" : "0 2px 6px rgba(0,0,0,0.45)";
          badge.style.zIndex = on ? "10" : "";
        });
        stage.requestRender();
      };

      const setRoute = (wps: TourWaypoint[]) => {
        while (routeGroup.children.length) routeGroup.remove(routeGroup.children[0]);
        markers = [];
        if (routeLine) {
          routeLineGeo?.dispose();
          if (routeLineMat) {
            const idx = built.lineMaterials.indexOf(routeLineMat);
            if (idx >= 0) built.lineMaterials.splice(idx, 1);
            routeLineMat.dispose();
          }
          routeLine = null;
          routeLineGeo = null;
          routeLineMat = null;
        }
        if (!wps.length) {
          stage.requestRender();
          return;
        }

        wps.forEach(([lon, lat], idx) => {
          const [x, z] = built.terrain.toXZ(lon, lat);
          const y = built.terrain.yAt(x, z) + 12;
          const mat = idx === 0 ? pinMatStart : idx === wps.length - 1 ? pinMatEnd : pinMatMid;
          const m = new THREE.Mesh(pinGeo, mat);
          m.position.set(x, y, z);
          routeGroup.add(m);
          const badge = document.createElement("div");
          badge.className = "rounded-full border border-white/70 px-1.5 text-[10px] leading-4 font-bold text-[#090b10]";
          badge.style.background = waypointColor(idx, wps.length);
          badge.textContent = waypointLetter(idx);
          const label = new CSS2DObject(badge);
          label.position.set(x, y + 34, z);
          routeGroup.add(label);
          markers.push({ mesh: m, badge });
        });
        highlightWaypoint(highlighted);

        if (wps.length >= 2) {
          const dense = densify(
            wps.map(([lon, lat]) => built.terrain.toXZ(lon, lat)),
            18,
          );
          const coords = dense.flatMap(([x, z]) => [x, built.terrain.yAt(x, z) + 6, z]);
          routeLineGeo = new LineGeometry();
          routeLineGeo.setPositions(coords);
          routeLineMat = new LineMaterial({ color: "#38bdf8", linewidth: 4.5, worldUnits: false });
          routeLineMat.resolution.set(el.clientWidth || 800, el.clientHeight || 500);
          built.lineMaterials.push(routeLineMat);
          routeLine = new Line2(routeLineGeo, routeLineMat);
          routeLine.frustumCulled = false;
          routeGroup.add(routeLine);
        }
        stage.requestRender();
      };

      // Click-to-drop waypoints on snow mesh (ignore orbit drags > 5px)
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let downX = 0;
      let downY = 0;
      const onPointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };
      const onPointerUp = (e: PointerEvent) => {
        if (!drawRef.current) return;
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
        const r = renderer.domElement.getBoundingClientRect();
        pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        raycaster.setFromCamera(pointer, camera);
        const hit = raycaster.intersectObject(built.surfaceMesh, false)[0];
        if (!hit) return;
        const [lon, lat] = built.terrain.toLonLat(hit.point.x, hit.point.z);
        const ele = Math.round(built.terrain.elevationAt(hit.point.x, hit.point.z));
        setWaypoints((prev) => [...prev, [+lon.toFixed(6), +lat.toFixed(6), ele]]);
      };
      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointerup", onPointerUp);

      api.current = {
        setLayer: (l) => {
          built.setTerrainLayer(l);
          stage.requestRender();
        },
        setSunHour: (h) => stage.setSunHour(h),
        setRoute,
        highlightWaypoint,
        resetView: () => {
          stage.homeView();
          stage.requestRender();
        },
      };

      return () => {
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        renderer.domElement.removeEventListener("pointerup", onPointerUp);
        setRoute([]);
        stage.scene.remove(routeGroup);
        pinGeo.dispose();
        pinMatStart.dispose();
        pinMatMid.dispose();
        pinMatEnd.dispose();
        stage.dispose();
        api.current = null;
      };
    }

    return () => {
      disposed = true;
      cleanup();
    };
  }, [resolvedUrl, initialData, mountainKey, reloadKey]);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileSheetOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileSheetOpen]);

  useEffect(() => {
    api.current?.setLayer(layer);
  }, [layer, status]);
  useEffect(() => {
    api.current?.setSunHour(sunHour);
  }, [sunHour, status]);
  useEffect(() => {
    api.current?.setRoute(waypoints);
  }, [waypoints, status]);
  // a removed waypoint can't stay hovered
  const hoveredIdx = hoveredWaypointIdx !== null && hoveredWaypointIdx < waypoints.length ? hoveredWaypointIdx : null;
  useEffect(() => {
    api.current?.highlightWaypoint(hoveredIdx);
  }, [hoveredIdx, status]);

  const analysis = useMemo(() => {
    if (!terrain || waypoints.length < 2) return null;
    return analyzeTourWaypoints(waypoints, terrain);
  }, [waypoints, terrain]);

  /** each waypoint's distance along the route and terrain elevation, matching the profile's samples */
  const stops = useMemo(() => {
    if (!terrain) return waypoints.map(([, , ele]) => ({ distM: 0, eleM: ele }));
    let distM = 0;
    let prev: [number, number] | null = null;
    return waypoints.map(([lon, lat]) => {
      const xz = terrain.toXZ(lon, lat);
      if (prev) distM += Math.hypot(xz[0] - prev[0], xz[1] - prev[1]);
      prev = xz;
      return { distM, eleM: terrain.elevationAt(xz[0], xz[1]) };
    });
  }, [waypoints, terrain]);

  function onDownloadGpx() {
    if (waypoints.length < 2) return;
    const name = tourName.trim() || `${mountainKey}-tour`;
    const gpx = tourToGpx(name, waypoints);
    const blob = new Blob([gpx], { type: "application/gpx+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.gpx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  async function onCacheOffline() {
    if (!("caches" in window)) return;
    try {
      const cache = await caches.open(OFFLINE_CACHE);
      if (initialData) {
        await cache.put(resolvedUrl, new Response(JSON.stringify(initialData), { headers: { "Content-Type": "application/json" } }));
      } else {
        await cache.add(resolvedUrl);
      }
      setOfflineSaved(true);
    } catch {
      setError("Couldn't cache offline snapshot in this browser.");
    }
  }

  async function onSaveTour(e: React.FormEvent) {
    e.preventDefault();
    if (!analysis || !tourName.trim()) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/tours", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mountain: mountainKey,
        name: tourName.trim(),
        notes: notes.trim() || null,
        visibility,
        waypoints,
        distanceM: analysis.distanceM,
        gainM: analysis.gainM,
        dropM: analysis.dropM,
        maxPitchDeg: analysis.maxPitchDeg,
        avgPitchDeg: analysis.avgPitchDeg,
        aspect: analysis.aspect,
        avyExposurePct: analysis.avyExposurePct,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Couldn't save tour plan.");
      return;
    }
    setTourName("");
    setNotes("");
    router.refresh();
  }

  async function onDeleteTour(id: string) {
    await fetch(`/api/tours/${id}`, { method: "DELETE" });
    router.refresh();
  }

  // Elevation profile SVG math
  const svgProfile = useMemo(() => {
    if (!analysis || analysis.profile.length < 2) return null;
    const pts = analysis.profile;
    const maxDist = Math.max(1, pts[pts.length - 1].distM);
    const minEle = Math.min(...pts.map((p) => p.eleM));
    const maxEle = Math.max(...pts.map((p) => p.eleM));
    const spanEle = Math.max(10, maxEle - minEle);
    const W = 640;
    const H = 120;
    const segs = pts.slice(1).map((p, idx) => {
      const a = pts[idx];
      const x1 = (a.distM / maxDist) * W;
      const y1 = H - 10 - ((a.eleM - minEle) / spanEle) * (H - 22);
      const x2 = (p.distM / maxDist) * W;
      const y2 = H - 10 - ((p.eleM - minEle) / spanEle) * (H - 22);
      return { x1, y1, x2, y2, color: pitchColor(p.pitchDeg) };
    });
    const marks = stops.map((s, idx) => ({
      x: Math.max(0, Math.min(W, (s.distM / maxDist) * W)),
      y: Math.max(4, Math.min(H - 4, H - 10 - ((s.eleM - minEle) / spanEle) * (H - 22))),
      color: waypointColor(idx, stops.length),
    }));
    return { W, H, minEle, maxEle, segs, marks };
  }, [analysis, stops]);

  return (
    <div className="space-y-6">
      {/* 3D Interactive Click-to-Draw Canvas */}
      <div className="relative h-[68vh] min-h-[420px] overflow-hidden rounded-2xl border border-line bg-gradient-to-b from-[#4f8ad1] via-[#9bc8ec] to-[#eaf2fa] shadow-card">
        <div ref={host} className={`absolute inset-0 ${drawMode ? "cursor-crosshair" : "cursor-grab"}`} />

        {status !== "ready" && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-[#5d6678]">
            {status === "loading" ? "Loading 3D terrain…" : "Couldn't load 3D terrain."}
          </div>
        )}

        {contextLost && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-bg/92 px-6 text-center">
            <p className="text-sm font-medium text-ink">3D paused by device memory</p>
            <p className="max-w-xs text-xs text-ink-soft">Reload the terrain to continue planning your route.</p>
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
          </div>
        )}

        {/* Desktop top-left planner instructions & Slope legend */}
        <div className="pointer-events-none absolute top-3 left-3 hidden flex-col gap-1.5 md:flex">
          <div className="rounded-lg border border-line bg-bg/80 px-3 py-1.5 text-xs text-ink backdrop-blur">
            {drawMode ? "Click anywhere on the snow to drop waypoints · drag to orbit" : "Orbit mode · switch to Draw Route to click waypoints"}
          </div>
          {layer === "slope" && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-bg/80 px-3 py-1 text-[11px] text-ink-soft backdrop-blur">
              <span className="font-semibold text-ink">Slope °</span>
              {SLOPE_KEY.map((b) => (
                <span key={b.label} className="num flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-sm" style={{ background: b.color }} /> {b.label}
                </span>
              ))}
            </div>
          )}
          {layer === "aspect" && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-bg/80 px-3 py-1 text-[11px] text-ink-soft backdrop-blur">
              <span className="font-semibold text-ink">Aspect</span>
              {ASPECT_KEY.map((b) => (
                <span key={b.label} className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: b.color }} /> {b.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Mobile active-layer legend pill (hidden on snow layer) */}
        {layer !== "snow" && (
          <div className="pointer-events-auto absolute top-3 left-3 z-20 flex max-w-[calc(100%-4.5rem)] flex-wrap items-center gap-2 rounded-xl border border-line-strong bg-bg/92 py-1 pr-1.5 pl-2.5 text-[11px] text-ink-soft shadow-lg md:hidden">
            <span className="font-semibold text-ink">{layer === "slope" ? "Slope °" : "Aspect"}</span>
            {(layer === "slope" ? SLOPE_KEY : ASPECT_KEY).map((b) => (
              <span key={b.label} className="num flex items-center gap-1">
                <span className={`inline-block h-2 w-2 ${layer === "slope" ? "rounded-sm" : "rounded-full"}`} style={{ background: b.color }} />
                {b.label}
              </span>
            ))}
            <button
              type="button"
              onClick={() => setLayer("snow")}
              aria-label="Back to snow layer"
              className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink/10 text-ink"
            >
              <X size={11} aria-hidden />
            </button>
          </div>
        )}

        {/* Mobile top-right compact icon stack */}
        {status === "ready" && (
          <div className="absolute top-3 right-3 z-20 flex flex-col gap-2 md:hidden">
            <button
              type="button"
              onClick={() => setMobileSheetOpen(true)}
              aria-label="Planner controls"
              className={MOBILE_ICON_BTN}
            >
              <SlidersHorizontal size={18} aria-hidden />
              {(sunHour !== null || offlineSaved) && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-accent" aria-hidden />}
            </button>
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

        {/* Bottom HUD stack (Sun Scrubber sits cleanly above toolbar without overlap) */}
        {status === "ready" && (
          <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex flex-col gap-2">
            <SunTimeSlider hour={sunHour} onChange={setSunHour} />

            {/* Mobile compact primary action pill */}
            <div className="pointer-events-auto mx-auto flex items-center gap-1 rounded-xl border border-line-strong bg-bg/92 p-1 shadow-xl md:hidden">
              <button
                type="button"
                onClick={() => setDrawMode((v) => !v)}
                aria-pressed={drawMode}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${drawMode ? "bg-accent/20 text-accent" : "text-ink-soft"}`}
              >
                {drawMode ? "Draw" : "Orbit"}
              </button>
              <button
                type="button"
                disabled={waypoints.length === 0}
                onClick={() => setWaypoints((prev) => prev.slice(0, -1))}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-ink disabled:opacity-40"
              >
                <Undo2 size={12} aria-hidden /> Undo ({waypoints.length})
              </button>
              <button
                type="button"
                disabled={waypoints.length === 0}
                onClick={() => {
                  setWaypoints([]);
                  try {
                    window.localStorage.removeItem(`gapr.tour.draft.${mountainKey}`);
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-ink disabled:opacity-40"
              >
                <Trash2 size={12} aria-hidden /> Clear
              </button>
            </div>

            {/* Desktop bottom toolbar */}
            <div className="pointer-events-auto hidden flex-wrap items-center justify-between gap-2 md:flex">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDrawMode((v) => !v)}
                  className={drawMode ? GLASS_BTN.replace("border-line", "border-accent/70").replace("text-ink", "text-accent") : GLASS_BTN}
                >
                  {drawMode ? "Drawing waypoints (ON)" : "Draw route"}
                </button>
                <button
                  type="button"
                  disabled={waypoints.length === 0}
                  onClick={() => setWaypoints((prev) => prev.slice(0, -1))}
                  className={GLASS_BTN}
                >
                  <Undo2 size={12} aria-hidden /> Undo ({waypoints.length})
                </button>
                <button
                  type="button"
                  disabled={waypoints.length === 0}
                  onClick={() => {
                    setWaypoints([]);
                    try {
                      window.localStorage.removeItem(`gapr.tour.draft.${mountainKey}`);
                    } catch {
                      // ignore
                    }
                  }}
                  className={GLASS_BTN}
                >
                  <Trash2 size={12} aria-hidden /> Clear
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-bg/75 p-1 backdrop-blur">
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
                      onClick={() => setLayer(id)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${layer === id ? "bg-ink/12 text-ink" : "text-ink-soft hover:text-ink"}`}
                    >
                      <Icon size={11} aria-hidden /> {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setSunHour((h) => (h === null ? 10 : null))}
                  className={sunHour !== null ? GLASS_BTN.replace("border-line", "border-warn/70").replace("text-ink", "text-warn") : GLASS_BTN}
                >
                  <Sun size={12} aria-hidden /> {sunHour !== null ? formatSolarHour(sunHour) : "Sun"}
                </button>
                <button type="button" onClick={() => api.current?.resetView()} className={GLASS_BTN}>
                  Reset view
                </button>
                <button type="button" onClick={onCacheOffline} className={GLASS_BTN}>
                  {offlineSaved ? <Check size={12} className="text-good" aria-hidden /> : <HardDriveDownload size={12} aria-hidden />}
                  {offlineSaved ? "Cached offline" : "Cache offline"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Planner Controls Slide-Up Bottom Sheet */}
        {status === "ready" && mobileSheetOpen && (
          <div className="fixed inset-0 z-50 flex items-end md:hidden" role="dialog" aria-modal="true" aria-label="Planner controls">
            <button type="button" className="fixed inset-0 bg-black/55" aria-label="Close planner controls" onClick={() => setMobileSheetOpen(false)} />
            <div className="relative z-10 flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-line-strong bg-bg pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl">
              <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-ink/20" aria-hidden />
              <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                <span className="text-sm font-semibold text-ink">Planner Controls</span>
                <button type="button" onClick={() => setMobileSheetOpen(false)} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:text-ink">
                  <X size={16} aria-hidden />
                </button>
              </div>
              <div className="space-y-4 overflow-y-auto px-4 py-3">
                <p className="text-xs text-ink-soft">
                  {drawMode ? "Tap on the snow to drop waypoints. Drag with one finger to orbit." : "Orbit mode active. Switch to Draw to add waypoints."}
                </p>

                <section className="space-y-2">
                  <h3 className="label text-[10px]">Terrain Layer</h3>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-line bg-raised p-1" role="group" aria-label="Terrain layer">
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
                        onClick={() => setLayer(id)}
                        aria-pressed={layer === id}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium ${layer === id ? "bg-ink/12 text-ink" : "text-ink-soft"}`}
                      >
                        <Icon size={13} aria-hidden /> {label}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="space-y-2">
                  <h3 className="label text-[10px]">Lighting &amp; Tools</h3>
                  <button
                    type="button"
                    onClick={() => {
                      if (sunHour === null) {
                        setSunHour(10);
                        setMobileSheetOpen(false);
                      } else {
                        setSunHour(null);
                      }
                    }}
                    aria-pressed={sunHour !== null}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${sunHour !== null ? "border-warn/60 bg-warn/15 text-warn" : "border-line bg-raised text-ink"}`}
                  >
                    <Sun size={14} aria-hidden />
                    {sunHour !== null ? `Sun Time: ${formatSolarHour(sunHour)} (Tap to reset)` : "Sun Time Scrubber"}
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onCacheOffline();
                        setMobileSheetOpen(false);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-raised px-3 py-2 text-xs font-medium text-ink"
                    >
                      {offlineSaved ? <Check size={13} className="text-good" aria-hidden /> : <HardDriveDownload size={13} aria-hidden />}
                      {offlineSaved ? "Cached offline" : "Cache offline"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        api.current?.resetView();
                        setMobileSheetOpen(false);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-raised px-3 py-2 text-xs font-medium text-ink"
                    >
                      <RotateCcw size={13} className="text-accent" aria-hidden /> Reset view
                    </button>
                  </div>
                </section>

                <section className="space-y-2 border-t border-line pt-3 text-[11px] text-ink-soft">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">Slope °</span>
                    {SLOPE_KEY.map((b) => (
                      <span key={b.label} className="num flex items-center gap-1">
                        <span className="inline-block h-2 w-2 rounded-sm" style={{ background: b.color }} /> {b.label}
                      </span>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">Aspect</span>
                    {ASPECT_KEY.map((b) => (
                      <span key={b.label} className="flex items-center gap-1">
                        <span className="inline-block h-2 w-2 rounded-full" style={{ background: b.color }} /> {b.label}
                      </span>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Regional avalanche forecast + route cross-check */}
      {avalanche !== undefined && (
        <AvalancheCard
          bulletin={avalanche}
          tourCheck={
            analysis
              ? { aspect: analysis.aspect, maxPitchDeg: analysis.maxPitchDeg, avyExposurePct: analysis.avyExposurePct }
              : null
          }
        />
      )}

      {/* Route Elevation & Slope Profile */}
      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionTitle right={analysis ? `${waypoints.length} waypoints · computed offline` : "Click 2+ points on the terrain"}>
            Route profile &amp; slope analysis
          </SectionTitle>
          <button type="button" disabled={!analysis} onClick={onDownloadGpx} className="btn-ghost text-xs">
            <Download size={13} aria-hidden /> Export GPX
          </button>
        </div>

        {analysis ? (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <div className="label">Distance</div>
                <div className="num text-xl font-semibold">{miles(analysis.distanceM)} mi</div>
              </div>
              <div>
                <div className="label">Climb (gain)</div>
                <div className="num text-xl font-semibold text-uphill">+{feet(analysis.gainM)} ft</div>
              </div>
              <div>
                <div className="label">Descent (drop)</div>
                <div className="num text-xl font-semibold text-vert">-{feet(analysis.dropM)} ft</div>
              </div>
              <div>
                <div className="label">Max / Avg pitch</div>
                <div className="num text-xl font-semibold">
                  {analysis.maxPitchDeg}° <span className="text-sm text-ink-soft">/ {analysis.avgPitchDeg}°</span>
                </div>
              </div>
              <div>
                <div className="label">Dominant aspect</div>
                <div className="num text-xl font-semibold">{analysis.aspect}</div>
              </div>
              <div>
                <div className="label">Avy terrain (27–45°)</div>
                <div className={`num flex items-center gap-1 text-xl font-semibold ${analysis.avyExposurePct >= 0.35 ? "text-warn" : "text-good"}`}>
                  {analysis.avyExposurePct >= 0.35 && <AlertTriangle size={15} aria-hidden />}
                  {Math.round(analysis.avyExposurePct * 100)}%
                </div>
              </div>
            </div>

            {svgProfile && (
              <div className="rounded-xl border border-line bg-raised p-3">
                <svg viewBox={`0 0 ${svgProfile.W} ${svgProfile.H}`} className="h-28 w-full overflow-visible" role="img" aria-label="Tour elevation and slope profile">
                  {svgProfile.segs.map((s, idx) => (
                    <line key={idx} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.color} strokeWidth={3} strokeLinecap="round" />
                  ))}
                  {hoveredIdx !== null && svgProfile.marks[hoveredIdx] && (
                    <line
                      x1={svgProfile.marks[hoveredIdx].x}
                      x2={svgProfile.marks[hoveredIdx].x}
                      y1={0}
                      y2={svgProfile.H}
                      stroke="var(--color-ink-faint, #5d6678)"
                      strokeDasharray="3 3"
                      vectorEffect="non-scaling-stroke"
                      pointerEvents="none"
                    />
                  )}
                  {svgProfile.marks.map((m, idx) => {
                    const on = idx === hoveredIdx;
                    return (
                      <g
                        key={idx}
                        transform={`translate(${m.x} ${m.y})`}
                        className="cursor-pointer"
                        onPointerEnter={() => setHoveredWaypointIdx(idx)}
                        onPointerLeave={() => setHoveredWaypointIdx((h) => (h === idx ? null : h))}
                      >
                        <circle r={on ? 9 : 5.5} fill={m.color} stroke={on ? "#ffffff" : "var(--color-bg, #090b10)"} strokeWidth={on ? 2.5 : 1.5} />
                        {on && (
                          <text y={3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#090b10" pointerEvents="none">
                            {waypointLetter(idx)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
                <div className="num mt-1 flex justify-between text-[11px] text-ink-faint">
                  <span>Min {feet(svgProfile.minEle)} ft</span>
                  <span>Colored by real LiDAR pitch (green &lt;27°, yellow 27°, amber 30°, red 35°, purple 40°+)</span>
                  <span>Max {feet(svgProfile.maxEle)} ft</span>
                </div>
              </div>
            )}

            <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4" aria-label="Tour waypoints" onPointerLeave={() => setHoveredWaypointIdx(null)}>
              {stops.map((s, idx) => {
                const on = idx === hoveredIdx;
                return (
                  <li
                    key={idx}
                    onPointerEnter={() => setHoveredWaypointIdx(idx)}
                    onFocus={() => setHoveredWaypointIdx(idx)}
                    tabIndex={0}
                    className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors outline-none ${on ? "border-accent/60 bg-accent/10" : "border-line bg-raised"}`}
                  >
                    <span
                      className={`flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold text-[#090b10] transition-shadow ${on ? "ring-2 ring-white" : ""}`}
                      style={{ background: waypointColor(idx, stops.length) }}
                      aria-hidden
                    >
                      {waypointLetter(idx)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-ink-soft">
                      <span className="sr-only">Waypoint {waypointLetter(idx)}: </span>
                      {idx === 0 ? "Start" : idx === stops.length - 1 ? "Finish" : `Waypoint ${waypointLetter(idx)}`}
                    </span>
                    <span className="num shrink-0 text-ink">{feet(s.eleM)} ft</span>
                    <span className="num w-14 shrink-0 text-right text-ink-faint">{miles(s.distM)} mi</span>
                  </li>
                );
              })}
            </ul>

            {signedIn && (
              <form onSubmit={onSaveTour} className="grid gap-3 border-t border-line pt-4 sm:grid-cols-4">
                <input
                  required
                  value={tourName}
                  onChange={(e) => setTourName(e.target.value)}
                  placeholder="Tour name (e.g. Dawn Patrol Ridge)"
                  maxLength={80}
                  className="rounded-lg border border-line bg-raised px-3 py-2 text-sm sm:col-span-2"
                />
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as "private" | "friends" | "public")}
                  className="rounded-lg border border-line bg-raised px-3 py-2 text-sm"
                >
                  <option value="private">Private tour</option>
                  <option value="friends">Crew only (friends)</option>
                  <option value="public">Public guidebook</option>
                </select>
                <button type="submit" disabled={saving || !tourName.trim()} className="btn-primary justify-center text-sm">
                  <Save size={14} aria-hidden /> {saving ? "Saving…" : "Save tour"}
                </button>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional snowpack / cornice / exit beta…"
                  maxLength={400}
                  className="rounded-lg border border-line bg-raised px-3 py-2 text-sm sm:col-span-4"
                />
              </form>
            )}
          </>
        ) : (
          <p className="text-sm text-ink-soft">
            Click two or more points directly on the 3D terrain above to trace a skin track or descent line. Elevation gain, pitch, avalanche terrain exposure, and GPX export compute locally — even offline.
          </p>
        )}
        {error && <p className="text-sm text-bad">{error}</p>}
      </section>

      {/* Saved Tours */}
      {savedTours.length > 0 && (
        <section className="card space-y-3 p-5">
          <SectionTitle right={`${savedTours.length} saved`}>Saved 3D Tour Plans</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {savedTours.map((t) => (
              <div key={t.id} className="card-raised flex flex-col justify-between gap-3 p-3.5 text-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold">{t.name}</span>
                    {t.visibility !== "public" && (
                      <span className="chip text-[10px]">
                        <Lock size={9} aria-hidden /> {t.visibility}
                      </span>
                    )}
                  </div>
                  <div className="num mt-1 flex flex-wrap gap-x-2.5 text-xs text-ink-soft">
                    <span>{miles(t.distanceM)} mi</span>
                    <span className="text-uphill">+{feet(t.gainM)} ft</span>
                    <span className="text-vert">-{feet(t.dropM)} ft</span>
                    <span>{t.maxPitchDeg}° max · {t.aspect}</span>
                  </div>
                  {t.notes && <p className="mt-1.5 text-xs text-ink-soft">{t.notes}</p>}
                </div>
                <div className="flex items-center justify-between border-t border-line pt-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setWaypoints(t.waypoints);
                      setTourName(t.name);
                    }}
                    className="font-medium text-accent hover:underline"
                  >
                    Load in 3D →
                  </button>
                  {signedIn && !t.isMine && <SafetyActions username={t.user.username} targetType="tour" targetId={t.id} />}
                  {t.isMine && (
                    <button type="button" onClick={() => onDeleteTour(t.id)} className="text-ink-faint hover:text-bad">
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
