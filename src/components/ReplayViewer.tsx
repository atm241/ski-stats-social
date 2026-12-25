"use client";

import { Circle, Film, Pause, Play, RectangleHorizontal, RectangleVertical, RotateCw, SkipForward, Swords, Video, Volume2, VolumeX, X } from "lucide-react";
import { initials } from "@/lib/avatars";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { StoredTrack } from "@/lib/analysis/process";
import type { Segment } from "@/lib/analysis/types";
import type { MeasuredTrick } from "@/lib/imu/tricks";
import type { SkierKit } from "@/lib/skierKit";
import { mountainUrl } from "@/lib/mountain/source";
import { buildMountainScene } from "@/lib/mountain/buildScene";
import { buildDirectorCut, sampleDirectorCut } from "@/lib/mountain/director";
import {
  clipTimelineFraction,
  effectiveClipStartMs,
  findTriggeredClip,
  forgetClipsAfter,
  matchClipToDay,
  NUDGE_STEP_S,
  nudgeClip,
  spotlightPlayS,
  type SyncedClip,
} from "@/lib/mountain/mediaSync";
import { createOccluderHider } from "@/lib/mountain/occlusion";
import { createParkTricks, type TrickFrame } from "@/lib/mountain/park";
import { type Activity, buildTimeline, indexAt, type ReplayPoint } from "@/lib/mountain/replay";
import { createSkier } from "@/lib/mountain/skier";
import { createStage, isMobileGpu, MOOD_LIST, MOODS, type MountainMood } from "@/lib/mountain/stage";
import { type GroundImages, loadGround, releaseGround } from "@/lib/mountain/surface";
import type { MountainData } from "@/lib/mountain/types";
import { useMapMode } from "@/lib/mapMode";
import { MapModeToggle } from "./MapModePicker";
import { ReplayViewer2D } from "./ReplayViewer2D";

const FT = 3.28084;
const LENGTHS_MIN = [1, 3, 5];
const SPEEDS = [1, 2, 4];
const MAX_LINE_GAP_MIN = 20; // idle shorter than this between a run and a lift = lift line
/** In the park the replay slows so each trick plays at about this many diorama meters per second. */
const TRICK_SPEED = 22;
/** ...and the camera moves in to this distance, at a three-quarter side angle so spins read. */
const PARK_CAM_DIST = 150;
const TRAIL: Record<Activity, string> = { run: "#ff4f8b", lift: "#8a90a0", skin: "#e07b39", drive: "#c4c8d0", idle: "#c4c8d0" };
const GHOST_COLOR = "#ff7a59";
const PRIMARY_COLOR = "#5cc8ff";

interface Hud {
  clock: string;
  clockMs: number;
  icon: string;
  label: string;
  verticalFt: number;
  run: number;
  runs: number;
  /** Director Cut highlight banner */
  caption?: string;
  /** Ghost race live lead/lag delta */
  ghost?: { opponent: string; deltaFt: number; elapsedS: number; finished: boolean };
  /** set while a park trick is playing; tricks are simulated until we can measure them */
  trick?: { label: string; source: "simulated" | "measured" };
}

interface Engine {
  setPlaying: (v: boolean) => void;
  seek: (fraction: number) => void;
  seekToClock: (ms: number) => void;
  setSpeed: (v: number) => void;
  setLength: (min: number) => void;
  setDirector: (v: boolean) => void;
  setMood: (m: MountainMood) => void;
  startRecording: () => void;
  cancelRecording: () => void;
  /** Seek to a synced clip and open it in the Spotlight right away. */
  playClip: (clip: SyncedClip) => void;
}

/** Auto-Cut Spotlight: a synced clip playing full-frame while the 3D flyover holds its spot. */
interface Spotlight {
  clip: SyncedClip;
  startedAtWallMs: number;
  durationS: number;
}
/** Wall-clock pause bookkeeping so photo Spotlights freeze while the replay is paused. */
interface SpotlightClock {
  pausedMs: number;
  pausedAt: number | null;
}
/** Clips nudged before the track start still fire when playback begins from 0. */
const PRE_ROLL_MS = 6 * 60_000;
const KEN_BURNS_SCALE = 1.12;

function spotlightElapsedS(sp: Spotlight, media: HTMLVideoElement | HTMLImageElement | null, clock: SpotlightClock): number {
  if (sp.clip.kind === "video" && media instanceof HTMLVideoElement) return media.currentTime;
  const now = clock.pausedAt ?? performance.now();
  return Math.max(0, (now - sp.startedAtWallMs - clock.pausedMs) / 1000);
}

/** Try real audio first; if autoplay policy blocks unmuted play, fall back to muted. */
function playWithAudioFallback(el: HTMLVideoElement, onMuted: () => void) {
  el.play().catch(() => {
    el.muted = true;
    onMuted();
    el.play().catch(() => {});
  });
}

/** Source rect that center-crops (object-fit: cover) a `sw`×`sh` source into a `dw`×`dh` frame, optionally zoomed. */
function coverRect(sw: number, sh: number, dw: number, dh: number, zoom = 1) {
  const srcAspect = sw / Math.max(1, sh);
  const dstAspect = dw / Math.max(1, dh);
  let w = sw;
  let h = sh;
  if (srcAspect > dstAspect) w = sh * dstAspect;
  else if (srcAspect < dstAspect) h = sw / dstAspect;
  w /= zoom;
  h /= zoom;
  return { sx: (sw - w) / 2, sy: (sh - h) / 2, sw: w, sh: h };
}

type Rider = { avatar: string; displayName: string; kit?: SkierKit };
/** A friend who skied with the rider that day: drawn as a second skier at the same clock time. */
export type ReplayCompanion = { track: StoredTrack; segments: Segment[]; rider: Rider };
/** Run-start aligned friend ghost for head-to-head racing down a shared trail. */
export type ReplayGhost = { trail: string; track: StoredTrack; segments: Segment[]; rider: Rider; durationS: number; localDate: string };
const COMPANION_COLORS = ["#ff7a59", "#a78bfa", "#34d399", "#fbbf24"];

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (msg: string) => void };
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      resolve(res.slice(res.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

interface ReplayViewerProps {
  slug: string;
  track: StoredTrack;
  segments: Segment[];
  timeZone: string;
  rider: Rider;
  title: string;
  companions?: ReplayCompanion[];
  ghost?: ReplayGhost;
  measuredTricks?: MeasuredTrick[];
}

/** 3D fly-along replay, or (2D Lite mode) a zero-WebGL animated SVG replay. Switching remounts cleanly. */
export function ReplayViewer(props: ReplayViewerProps) {
  const [mode] = useMapMode();
  return mode === "lite" ? <ReplayViewer2D {...props} /> : <ReplayViewer3D {...props} />;
}

function ReplayViewer3D(props: ReplayViewerProps) {
  const { slug, track, segments, timeZone, rider, title, companions, ghost, measuredTricks } = props;
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [contextLost, setContextLost] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const [lengthMin, setLengthMin] = useState(3);
  const [speed, setSpeed] = useState(ghost ? 2 : 1);
  const [portrait, setPortrait] = useState(false);
  const [director, setDirector] = useState(false);
  const [mood, setMood] = useState<MountainMood>("bluebird");
  const [directorTotalS, setDirectorTotalS] = useState(40);
  const [ghostTotalS, setGhostTotalS] = useState(ghost?.durationS ?? 60);
  const [hud, setHud] = useState<Hud | null>(null);
  const [recording, setRecording] = useState<null | { elapsed: number; error?: string }>(null);
  const [clips, setClips] = useState<SyncedClip[]>([]);
  const clipInputRef = useRef<HTMLInputElement>(null);
  const clipsRef = useRef<SyncedClip[]>([]);
  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);
  // Auto-Cut Spotlight state
  const [spotlight, setSpotlight] = useState<Spotlight | null>(null);
  const [spotlightPct, setSpotlightPct] = useState(0);
  const [clipMuted, setClipMuted] = useState(false);
  /** Maps a day clock (ms) to the scrubber's 0..1 axis (the timeline is activity-weighted, not clock-linear). */
  const [clockToProgress, setClockToProgress] = useState<((ms: number) => number) | null>(null);
  const playedClipIdsRef = useRef<Set<string>>(new Set());
  const spotlightActiveRef = useRef(false);
  const spotlightRef = useRef<Spotlight | null>(null);
  const spotlightMediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const spotlightClockRef = useRef<SpotlightClock>({ pausedMs: 0, pausedAt: null });
  useEffect(() => {
    spotlightRef.current = spotlight;
  }, [spotlight]);
  useEffect(() => {
    return () => {
      clipsRef.current.forEach((c) => URL.revokeObjectURL(c.url));
    };
  }, []);
  const portraitRef = useRef(portrait);
  useEffect(() => {
    portraitRef.current = portrait;
  }, [portrait]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};
    const loaded = fetch(mountainUrl(slug)).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<MountainData>;
    });
    Promise.all([loaded, loadGround(slug)])
      .then(([data, ground]) => {
        if (disposed) return releaseGround(ground);
        cleanup = mount(el, data, ground);
        setStatus("ready");
      })
      .catch((e) => {
        console.error(e);
        if (!disposed) setStatus("error");
      });

    function mount(el: HTMLDivElement, data: MountainData, ground: GroundImages) {
      const mobile = isMobileGpu();
      const built = buildMountainScene(data, { mobile, ground });
      const stage = createStage(el, built, {
        mobile,
        onContextLost: () => setContextLost(true),
        onContextRestored: () => setContextLost(false),
      });
      const { scene, camera, controls, renderer } = stage;
      stage.peakLabels.visible = false;
      stage.lineLabels.visible = false; // the HUD names the line you are on

      const tl = buildTimeline(track, segments, built.terrain, data);
      const cut = buildDirectorCut(tl, segments);
      setDirectorTotalS(cut.totalDurationS);
      const park = createParkTricks(built.parkFeatures, built.terrain, measuredTricks ?? []);
      const stationHider = createOccluderHider(built.stations); // lift stations in front of the camera get out of the way
      const pts = tl.points;
      const n = pts.length;
      const clockFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
      const pAtClock = (ms: number) => {
        let lo = 0;
        let hi = n - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (pts[mid].t <= ms) lo = mid;
          else hi = mid - 1;
        }
        const a = pts[lo];
        const b = pts[Math.min(lo + 1, n - 1)];
        const f = b.t > a.t ? Math.max(0, Math.min(1, (ms - a.t) / (b.t - a.t))) : 0;
        return a.p + (b.p - a.p) * f;
      };
      setClockToProgress(() => (ms: number) => Math.max(0, Math.min(1, pAtClock(ms) / Math.max(1e-9, tl.rawLength))));

      // Run number and idle-stretch meaning for every point, computed once.
      const runNo: number[] = [];
      let runs = 0;
      pts.forEach((pt, i) => {
        if (pt.activity === "run" && (i === 0 || pts[i - 1].segment !== pt.segment)) runs++;
        runNo.push(runs);
      });
      const idleLabel: string[] = new Array(n).fill("");
      for (let i = 0; i < n; ) {
        if (pts[i].activity !== "idle") {
          i++;
          continue;
        }
        let j = i;
        while (j + 1 < n && pts[j + 1].activity === "idle") j++;
        const mins = (pts[j].t - pts[i].t) / 60000;
        const before = i > 0 ? pts[i - 1].activity : null;
        const after = j + 1 < n ? pts[j + 1].activity : null;
        const label = after === "lift" && before !== "lift" && mins < MAX_LINE_GAP_MIN ? "In the lift line" : i === 0 ? "Getting ready" : j === n - 1 ? "Day's done!" : mins > MAX_LINE_GAP_MIN ? "Lunch break" : "Catching a breather";
        for (let k = i; k <= j; k++) idleLabel[k] = label;
        i = j + 1;
      }
      const describe = (pt: ReplayPoint, i: number) => {
        if (ghost) return { icon: PRIMARY_COLOR, label: `Racing ${ghost.trail}` };
        switch (pt.activity) {
          case "run":
            return { icon: "#5cc8ff", label: `Skiing ${pt.place ?? "a run"}` };
          case "lift":
            return { icon: "#a78bfa", label: `Riding ${pt.place ?? "the lift"}` };
          case "skin":
            return { icon: "#fbbf24", label: "Climbing under your own power" };
          case "drive":
            return { icon: "#5d6678", label: "Car ride" };
          default:
            return { icon: idleLabel[i] === "In the lift line" ? "#fbbf24" : "#5d6678", label: idleLabel[i] };
        }
      };

      // Skier + floating avatar bubble
      const nameBubble = (name: string, color: string) => {
        const bubble = document.createElement("div");
        bubble.className = "flex items-center gap-1.5 rounded-full border border-white/10 bg-[#090b10]/90 py-0.5 pr-2.5 pl-0.5 text-xs font-medium text-[#e8edf5] shadow-lg whitespace-nowrap";
        bubble.innerHTML = `<span style="display:inline-flex;width:20px;height:20px;border-radius:999px;align-items:center;justify-content:center;font-size:9px;font-weight:600;background:${color}26;color:${color}"></span><span></span>`;
        (bubble.children[0] as HTMLElement).textContent = initials(name);
        (bubble.children[1] as HTMLElement).textContent = name;
        const marker = new CSS2DObject(bubble);
        scene.add(marker);
        return marker;
      };
      const skier = createSkier(rider.kit ?? (ghost ? PRIMARY_COLOR : undefined));
      scene.add(skier.object);
      const marker = nameBubble(rider.displayName, rider.kit?.jacket ?? PRIMARY_COLOR);

      // Ghost race setup: align primary & opponent timelines to elapsedS = 0 at run start
      const ghostTl = ghost ? buildTimeline(ghost.track, ghost.segments, built.terrain, data) : null;
      const myRunDurationS = Math.max(1, (pts[n - 1].t - pts[0].t) / 1000);
      const oppRunDurationS = ghostTl && ghostTl.points.length > 1 ? Math.max(1, (ghostTl.points[ghostTl.points.length - 1].t - ghostTl.points[0].t) / 1000) : 0;
      const raceTotalS = Math.max(myRunDurationS, oppRunDurationS);
      if (ghost) setGhostTotalS(raceTotalS);

      let ghostFig: ReturnType<typeof createSkier> | null = null;
      let ghostMarker: CSS2DObject | null = null;
      let ghostTrailGeo: LineGeometry | null = null;
      let ghostTrailMat: LineMaterial | null = null;
      const ghostPos = new THREE.Vector3();
      let ghostYaw = 0;

      if (ghost && ghostTl && ghostTl.points.length > 1) {
        ghostFig = createSkier(ghost.rider.kit ?? GHOST_COLOR);
        scene.add(ghostFig.object);
        ghostMarker = nameBubble(`${ghost.rider.displayName} (Ghost)`, ghost.rider.kit?.jacket ?? GHOST_COLOR);
        ghostTrailGeo = new LineGeometry();
        ghostTrailGeo.setPositions(ghostTl.points.flatMap((p) => [p.x, p.y + 4.5, p.z]));
        ghostTrailMat = new LineMaterial({ color: GHOST_COLOR, linewidth: 3, worldUnits: false, transparent: true, opacity: 0.85 });
        ghostTrailMat.resolution.set(el.clientWidth, el.clientHeight);
        built.lineMaterials.push(ghostTrailMat);
        const ghostTrail = new Line2(ghostTrailGeo, ghostTrailMat);
        ghostTrail.frustumCulled = false;
        scene.add(ghostTrail);
      }

      // Friends who skied that day ride along on their own tracks, matched by clock time.
      const crew = ghost
        ? []
        : (companions ?? []).map((c, k) => {
            const color = c.rider.kit?.jacket ?? COMPANION_COLORS[k % COMPANION_COLORS.length];
            const fig = createSkier(c.rider.kit ?? color);
            scene.add(fig.object);
            return { pts: buildTimeline(c.track, c.segments, built.terrain, data).points, fig, marker: nameBubble(c.rider.displayName, color), yaw: 0, pos: new THREE.Vector3() };
          });

      const sampleByClock = (P: ReplayPoint[], t: number, outPos: THREE.Vector3) => {
        let lo = 0;
        let hi = P.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (P[mid].t <= t) lo = mid;
          else hi = mid - 1;
        }
        const a = P[lo];
        const b = P[Math.min(lo + 1, P.length - 1)];
        const f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
        outPos.set(a.x + (b.x - a.x) * f, 0, a.z + (b.z - a.z) * f);
        outPos.y = a.activity === "lift" ? a.y + (b.y - a.y) * f : built.terrain.yAt(outPos.x, outPos.z);
        return { i: lo, a, b, f, verticalM: a.verticalM + (b.verticalM - a.verticalM) * f };
      };

      const placeCrew = (t: number, dt: number) => {
        for (const m of crew) {
          const P = m.pts;
          const on = P.length > 1 && t >= P[0].t && t <= P[P.length - 1].t;
          m.fig.object.visible = on;
          m.marker.visible = on;
          if (!on) continue;
          const { a, b } = sampleByClock(P, t, m.pos);
          if (Math.hypot(b.x - a.x, b.z - a.z) > 1) m.yaw = lerpAngle(m.yaw, Math.atan2(b.x - a.x, b.z - a.z), 1 - Math.exp(-dt * 6));
          m.fig.object.position.copy(m.pos);
          m.fig.object.rotation.y = m.yaw;
          m.fig.pose(a.activity, isPlaying && !spotlightActiveRef.current ? dt * Math.min(2, speedX) : 0, null);
          m.fig.setGroundY(built.terrain.yAt(m.pos.x, m.pos.z), a.activity !== "lift");
          m.marker.position.copy(m.pos).add(new THREE.Vector3(0, m.fig.height + 10, 0));
        }
      };

      // Trail: ground-hugging carved snow groove + crisp glowing replay ribbon above it
      const carveGeo = new LineGeometry();
      carveGeo.setPositions(pts.flatMap((p) => [p.x, p.y + 0.9, p.z]));
      const carveMat = new LineMaterial({ color: "#6f9bd1", linewidth: 5.5, worldUnits: false, transparent: true, opacity: 0.42 });
      carveMat.resolution.set(el.clientWidth, el.clientHeight);
      built.lineMaterials.push(carveMat);
      const carveTrail = new Line2(carveGeo, carveMat);
      carveTrail.frustumCulled = false;
      scene.add(carveTrail);

      const trailGeo = new LineGeometry();
      trailGeo.setPositions(pts.flatMap((p) => [p.x, p.y + 2.4, p.z]));
      const c = new THREE.Color();
      trailGeo.setColors(pts.flatMap((p) => c.set(ghost ? PRIMARY_COLOR : TRAIL[p.activity]).toArray()));
      const trailMat = new LineMaterial({ vertexColors: true, linewidth: 3, worldUnits: false, transparent: true, opacity: 0.92 });
      trailMat.resolution.set(el.clientWidth, el.clientHeight);
      built.lineMaterials.push(trailMat);
      const trail = new Line2(trailGeo, trailMat);
      trail.frustumCulled = false;
      scene.add(trail);

      // Instanced low-poly powder spray ("rooster tail") — 1 draw call, scale-to-zero lifecycle (no alpha sorting)
      const SPRAY_N = 64;
      const SPRAY_PEAK = 2.6; // instance scale at the puff's fullest (geometry radius 1.1)
      const SPRAY_MIN_SPEED = 6; // m/s: no rooster tail when crawling along a cat track
      const sprayGeo = new THREE.IcosahedronGeometry(1.1, 0);
      const sprayMat = new THREE.MeshLambertMaterial({ color: "#f5f9ff", flatShading: true });
      const sprayMesh = new THREE.InstancedMesh(sprayGeo, sprayMat, SPRAY_N);
      sprayMesh.frustumCulled = false;
      scene.add(sprayMesh);
      const sprayParticles = Array.from({ length: SPRAY_N }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0.6 }));
      let sprayHead = 0;
      let sprayAcc = 0;
      const sprayMat4 = new THREE.Matrix4();
      const sprayPosV = new THREE.Vector3();
      const sprayScaleV = new THREE.Vector3();
      const sprayQ = new THREE.Quaternion();
      const zeroScale = new THREE.Vector3(0, 0, 0);
      for (let k = 0; k < SPRAY_N; k++) {
        sprayMat4.compose(sprayPosV, sprayQ, zeroScale);
        sprayMesh.setMatrixAt(k, sprayMat4);
      }
      sprayMesh.instanceMatrix.needsUpdate = true;
      const emitSpray = (px: number, py: number, pz: number, dirYaw: number, roll: number) => {
        const p = sprayParticles[sprayHead++ % SPRAY_N];
        const side = roll >= 0 ? -1 : 1;
        const perpX = Math.cos(dirYaw) * side;
        const perpZ = -Math.sin(dirYaw) * side;
        p.x = px - Math.sin(dirYaw) * 4 + (Math.random() - 0.5) * 3;
        p.y = py + 2.2;
        p.z = pz - Math.cos(dirYaw) * 4 + (Math.random() - 0.5) * 3;
        // slight outward (away from the carving edge) + upward drift, trailing behind the tails
        p.vx = perpX * (6 + Math.random() * 8) - Math.sin(dirYaw) * 5;
        p.vy = 7 + Math.random() * 6;
        p.vz = perpZ * (6 + Math.random() * 8) - Math.cos(dirYaw) * 5;
        p.age = 0;
        p.life = 0.5 + Math.random() * 0.2; // ~0.6 s
      };
      const tickSpray = (dt: number) => {
        let dirty = false;
        for (let k = 0; k < SPRAY_N; k++) {
          const p = sprayParticles[k];
          if (p.age >= p.life) continue;
          dirty = true;
          p.age += dt;
          if (p.age >= p.life) {
            sprayMat4.compose(sprayPosV.set(p.x, p.y, p.z), sprayQ, zeroScale);
            sprayMesh.setMatrixAt(k, sprayMat4);
            continue;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.vy -= 9 * dt; // light powder hangs: gentle gravity so the drift stays upward early on
          const u = p.age / p.life;
          const s = SPRAY_PEAK * Math.min(1, u / 0.12) * (1 - u) ** 1.5; // quick pop, scale-to-zero decay
          sprayMat4.compose(sprayPosV.set(p.x, p.y, p.z), sprayQ, sprayScaleV.setScalar(s));
          sprayMesh.setMatrixAt(k, sprayMat4);
        }
        if (dirty) sprayMesh.instanceMatrix.needsUpdate = true;
      };

      // Playback state
      let lengthS = 3 * 60;
      let speedX = ghost ? 2 : 1;
      let isDirector = false;
      let reelTimeS = 0; // 0..cut.totalDurationS in Director Mode
      let raceElapsedS = 0; // 0..raceTotalS in Ghost Mode
      let playhead = 0; // in timeline units (0..tl.rawLength)
      let isPlaying = true;
      const rate = () => (tl.rawLength / lengthS) * speedX; // timeline units per real second
      let yaw = 0;
      const pos = new THREE.Vector3();
      const sampleAt = (p: number) => {
        const i = indexAt(pts, p);
        const a = pts[i];
        const b = pts[Math.min(i + 1, n - 1)];
        const f = b.p > a.p ? Math.min(1, (p - a.p) / (b.p - a.p)) : 0;
        pos.set(a.x + (b.x - a.x) * f, 0, a.z + (b.z - a.z) * f);
        pos.y = a.activity === "lift" ? a.y + (b.y - a.y) * f : built.terrain.yAt(pos.x, pos.z);
        return { i, a, b, f };
      };

      // Camera: start behind the skier, then follow; swing back behind them unless the user is steering.
      {
        const { a, b } = sampleAt(0);
        yaw = Math.atan2(b.x - a.x, b.z - a.z) || 0;
        controls.target.copy(pos).add(new THREE.Vector3(0, 8, 0));
        camera.position.copy(pos).add(new THREE.Vector3(-Math.sin(yaw) * 360, 190, -Math.cos(yaw) * 360));
        controls.update();
      }
      let lastUser = -Infinity;
      controls.addEventListener("start", () => (lastUser = performance.now()));
      const sph = new THREE.Spherical();
      const offset = new THREE.Vector3();
      const lerpAngle = (from: number, to: number, k: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

      // Recording: copy the WebGL canvas plus a burned-in HUD onto a 2D canvas and record that.
      let recorder: MediaRecorder | null = null;
      let recordStart = 0;
      const comp = document.createElement("canvas");
      const ctx = comp.getContext("2d")!;
      let hudNow: Hud | null = null;
      /** Auto-cut: while a Spotlight is up, the export shows the real clip full-frame instead of the 3D scene. */
      const drawSpotlightFrame = (w: number, h: number, u: number, font: string) => {
        const sp = spotlightRef.current;
        const media = spotlightMediaRef.current;
        if (!sp || !media) return false;
        const isVid = media instanceof HTMLVideoElement;
        const mw = isVid ? media.videoWidth : media.naturalWidth;
        const mh = isVid ? media.videoHeight : media.naturalHeight;
        if (!(isVid ? media.readyState >= 2 : media.complete) || !mw || !mh) return false;
        const frac = Math.min(1, spotlightElapsedS(sp, media, spotlightClockRef.current) / Math.max(0.1, sp.durationS));
        const crop = coverRect(mw, mh, w, h, isVid ? 1 : 1 + (KEN_BURNS_SCALE - 1) * frac);
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(media, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
        ctx.save();
        // Bottom-left Gapr telemetry pill
        const label = hudNow ? `${hudNow.label.slice(0, 30)} · ${hudNow.clock} · ${hudNow.verticalFt.toLocaleString()} ft` : sp.clip.name.slice(0, 30);
        ctx.font = `600 ${17 * u}px ${font}`;
        const brandW = ctx.measureText("GAPR").width;
        ctx.font = `500 ${17 * u}px ${font}`;
        const textW = ctx.measureText(label).width;
        const padX = 16 * u;
        const pillH = 40 * u;
        const pillW = Math.min(w - 48 * u, padX * 2 + brandW + 14 * u + textW);
        const px = 24 * u;
        const py = h - pillH - 28 * u;
        ctx.fillStyle = "rgba(9,11,16,0.72)";
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.textBaseline = "middle";
        ctx.font = `600 ${17 * u}px ${font}`;
        ctx.fillStyle = "#5cc8ff";
        ctx.fillText("GAPR", px + padX, py + pillH / 2);
        ctx.font = `500 ${17 * u}px ${font}`;
        ctx.fillStyle = "#e8edf5";
        ctx.fillText(label, px + padX + brandW + 14 * u, py + pillH / 2, pillW - padX * 2 - brandW - 14 * u);
        // Thin progress line along the bottom edge
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        ctx.fillRect(0, h - 4 * u, w, 4 * u);
        ctx.fillStyle = "#5cc8ff";
        ctx.fillRect(0, h - 4 * u, w * frac, 4 * u);
        ctx.restore();
        return true;
      };
      const drawComposite = () => {
        const src = renderer.domElement;
        const vertical = portraitRef.current;
        const w = vertical ? 720 : Math.round(src.width * Math.min(1, 1920 / Math.max(1, src.width)));
        const h = vertical ? 1280 : Math.round(src.height * Math.min(1, 1920 / Math.max(1, src.width)));
        if (comp.width !== w || comp.height !== h) {
          comp.width = w;
          comp.height = h;
        }
        // Center-crop cleanly if aspect differs (e.g. recording 9:16 from a wider container)
        const crop = coverRect(src.width, src.height, w, h);
        ctx.drawImage(src, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
        const u = w / (vertical ? 720 : 1280);
        const font = "Geist, ui-sans-serif, system-ui, sans-serif";
        if (drawSpotlightFrame(w, h, u, font)) return;
        if (!hudNow) return;
        ctx.save();
        const boxW = vertical ? 460 * u : 430 * u;
        const boxH = hudNow.caption ? 146 * u : 118 * u;
        ctx.fillStyle = "rgba(9,11,16,0.8)";
        ctx.beginPath();
        ctx.roundRect(24 * u, 24 * u, boxW, boxH, 16 * u);
        ctx.fill();
        ctx.fillStyle = "#e8edf5";
        ctx.font = `600 ${30 * u}px ${font}`;
        ctx.fillText(hudNow.clock, 44 * u, 66 * u);
        ctx.fillStyle = hudNow.icon;
        ctx.beginPath();
        ctx.arc(50 * u, 89 * u, 5 * u, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#e8edf5";
        ctx.font = `500 ${20 * u}px ${font}`;
        ctx.fillText(hudNow.label.slice(0, 36), 64 * u, 96 * u);
        ctx.fillStyle = "#8b95a8";
        ctx.fillText(`${hudNow.verticalFt.toLocaleString()} ft · run ${hudNow.run} of ${hudNow.runs}`, 44 * u, 126 * u);
        if (hudNow.caption) {
          ctx.fillStyle = "#5cc8ff";
          ctx.font = `600 ${17 * u}px ${font}`;
          ctx.fillText(hudNow.caption.slice(0, 42), 44 * u, 154 * u);
        }
        if (hudNow.ghost) {
          const gy = 24 * u + boxH + 10 * u;
          ctx.fillStyle = "rgba(9,11,16,0.8)";
          ctx.beginPath();
          ctx.roundRect(24 * u, gy, boxW, 46 * u, 12 * u);
          ctx.fill();
          const ahead = hudNow.ghost.deltaFt >= 0;
          ctx.fillStyle = ahead ? "#34d399" : GHOST_COLOR;
          ctx.font = `600 ${19 * u}px ${font}`;
          ctx.fillText(`${ahead ? "Ahead" : "Behind"} by ${Math.abs(hudNow.ghost.deltaFt)} ft vs ${hudNow.ghost.opponent}`, 44 * u, gy + 30 * u);
        }
        if (hudNow.trick) {
          const ty = 24 * u + boxH + 10 * u;
          ctx.fillStyle = "rgba(9,11,16,0.8)";
          ctx.beginPath();
          ctx.roundRect(24 * u, ty, boxW, 46 * u, 12 * u);
          ctx.fill();
          ctx.fillStyle = "#5cc8ff";
          ctx.font = `600 ${20 * u}px ${font}`;
          ctx.fillText(hudNow.trick.label, 44 * u, ty + 30 * u);
        }
        // Bottom title + Gapr badge
        ctx.fillStyle = "rgba(9,11,16,0.72)";
        ctx.beginPath();
        ctx.roundRect(24 * u, h - 56 * u, w - 48 * u, 36 * u, 10 * u);
        ctx.fill();
        ctx.font = `600 ${16 * u}px ${font}`;
        ctx.fillStyle = "#e8edf5";
        ctx.fillText(title.slice(0, vertical ? 44 : 80), 38 * u, h - 32 * u);
        ctx.fillStyle = "#5cc8ff";
        ctx.textAlign = "right";
        ctx.fillText("GAPR 3D", w - 38 * u, h - 32 * u);
        ctx.textAlign = "left";
        ctx.restore();
      };
      stage.afterRender(() => {
        if (recorder) drawComposite();
      });
      const finishRecording = (save: boolean) => {
        const r = recorder;
        recorder = null;
        if (!r) return;
        r.onstop = save
          ? async () => {
              const ext = r.mimeType.includes("mp4") ? "mp4" : "webm";
              const fileName = `${slug}-${portraitRef.current ? "reel" : "replay"}.${ext}`;
              const blob = new Blob(chunks, { type: r.mimeType });
              // Inside Expo WebView: hand base64 to native iOS/Android Share Sheet
              if (window.ReactNativeWebView) {
                try {
                  const base64 = await blobToBase64(blob);
                  window.ReactNativeWebView.postMessage(JSON.stringify({ type: "share-video", fileName, mimeType: r.mimeType, base64 }));
                  return;
                } catch {
                  // fall through to browser download
                }
              }
              // Mobile browsers with Web Share API Level 2 (native Share Sheet)
              const file = new File([blob], fileName, { type: r.mimeType });
              if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
                try {
                  await navigator.share({ files: [file], title });
                  return;
                } catch {
                  // user cancelled or unsupported -> fall back to download
                }
              }
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = fileName;
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
            }
          : null;
        r.stop();
        setRecording(null);
      };
      let chunks: Blob[] = [];

      let hudTimer = 0;
      let slow = 1; // park slow-motion factor on the playback rate
      let trick: TrickFrame | null = null;
      let parkBlend = 0; // 0 = normal follow camera, 1 = close park camera
      let normalRadius = 0;
      let parkDir = 0; // smoothed direction down the park, steadier than the skier's yaw in a pipe
      let inPipe = false; // pipe walls hide a side view: film it from high behind instead
      let directorShot: { shot: string; caption: string; clipFraction: number } | null = null;

      // Auto-Cut Spotlight: watch the day clock for synced clip starts and hold the flyover while one plays.
      let prevClockMs = pts[0].t - PRE_ROLL_MS;
      let resyncClips = false; // set after any seek/jump so the next frame re-anchors instead of "crossing" clips
      let lastDirectorClip = -1;
      const openSpotlight = (clip: SyncedClip) => {
        playedClipIdsRef.current.add(clip.id);
        spotlightActiveRef.current = true;
        spotlightClockRef.current = { pausedMs: 0, pausedAt: null };
        setSpotlightPct(0);
        setSpotlight({ clip, startedAtWallMs: performance.now(), durationS: clip.maxPlayS });
        hudTimer = 0;
      };
      const closeSpotlight = () => {
        spotlightActiveRef.current = false;
        setSpotlight(null);
      };
      const rewindClips = () => {
        closeSpotlight();
        resyncClips = true;
      };

      stage.onFrame((dt) => {
        let i = 0;
        let a = pts[0];
        let b = pts[Math.min(1, n - 1)];
        let f = 0;
        let myVerticalM = 0;
        let oppVerticalM = 0;
        let jumped = false;
        // Timeline holds still (camera settles on the spot) while a Spotlight clip plays.
        const advancing = isPlaying && !spotlightActiveRef.current;

        if (ghost) {
          if (isPlaying) {
            raceElapsedS = Math.min(raceTotalS, raceElapsedS + dt * speedX);
            if (raceElapsedS >= raceTotalS) {
              isPlaying = false;
              setPlaying(false);
              if (recorder) finishRecording(true);
            }
          }
          const myClock = pts[0].t + Math.min(raceElapsedS, myRunDurationS) * 1000;
          const sampled = sampleByClock(pts, myClock, pos);
          i = sampled.i;
          a = sampled.a;
          b = sampled.b;
          myVerticalM = sampled.verticalM;
          if (ghostTl && ghostFig && ghostMarker && ghostTrailGeo) {
            const oppClock = ghostTl.points[0].t + Math.min(raceElapsedS, oppRunDurationS) * 1000;
            const opp = sampleByClock(ghostTl.points, oppClock, ghostPos);
            oppVerticalM = opp.verticalM;
            if (Math.hypot(opp.b.x - opp.a.x, opp.b.z - opp.a.z) > 1) {
              ghostYaw = lerpAngle(ghostYaw, Math.atan2(opp.b.x - opp.a.x, opp.b.z - opp.a.z), 1 - Math.exp(-dt * 8));
            }
            ghostFig.object.position.copy(ghostPos);
            ghostFig.object.rotation.y = ghostYaw;
            ghostFig.pose("run", isPlaying && raceElapsedS < oppRunDurationS ? dt * Math.min(2, speedX) : 0, null);
            ghostFig.setGroundY(built.terrain.yAt(ghostPos.x, ghostPos.z), true);
            ghostMarker.position.copy(ghostPos).add(new THREE.Vector3(0, ghostFig.height + 10, 0));
            ghostTrailGeo.instanceCount = opp.i;
          }
        } else if (isDirector) {
          if (advancing) {
            reelTimeS = Math.min(cut.totalDurationS, reelTimeS + dt * speedX * slow);
            if (reelTimeS >= cut.totalDurationS) {
              isPlaying = false;
              setPlaying(false);
              if (recorder) finishRecording(true);
            }
          }
          const mapped = sampleDirectorCut(cut, reelTimeS);
          // cutting between highlight runs jumps the clock: don't count skipped stretches as "crossed"
          jumped = mapped.clipIndex !== lastDirectorClip;
          lastDirectorClip = mapped.clipIndex;
          playhead = mapped.p;
          directorShot = { shot: mapped.clip.shot, caption: mapped.clip.caption, clipFraction: mapped.clipFraction };
          const sampled = sampleAt(playhead);
          i = sampled.i;
          a = sampled.a;
          b = sampled.b;
          f = sampled.f;
        } else {
          directorShot = null;
          if (advancing) {
            playhead = Math.min(tl.rawLength, playhead + dt * rate() * slow);
            if (playhead >= tl.rawLength) {
              isPlaying = false;
              setPlaying(false);
              if (recorder) finishRecording(true);
            }
          }
          const sampled = sampleAt(playhead);
          i = sampled.i;
          a = sampled.a;
          b = sampled.b;
          f = sampled.f;
        }

        if (!ghost) {
          const clockNow = a.t + (b.t - a.t) * f;
          if (resyncClips) {
            resyncClips = false;
            playedClipIdsRef.current = forgetClipsAfter(clipsRef.current, playedClipIdsRef.current, clockNow);
            // from the very start of the day, also catch clips nudged to just before the first GPS fix
            prevClockMs = !isDirector && playhead <= 0 ? clockNow - PRE_ROLL_MS : clockNow;
          } else if (jumped) prevClockMs = clockNow;
          if (advancing) {
            const hit = findTriggeredClip(clipsRef.current, prevClockMs, clockNow, playedClipIdsRef.current);
            if (hit) openSpotlight(hit);
            // re-check just behind this clip once it's done, so back-to-back clips crossed in one frame still play
            prevClockMs = hit ? effectiveClipStartMs(hit) - 1 : clockNow;
          }
        }

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const travel = Math.atan2(dx, dz);

        // Park & measured IMU tricks: put the skier on the feature/jump and slow down so the trick is watchable.
        trick = null;
        let slowTarget = 1;
        let inPark = false;
        const tSec = Math.max(0, (a.t - track.t0) / 1000);
        if (!ghost && park.count && a.activity === "run" && Math.hypot(dx, dz) > 1) {
          trick = park.measuredAt(tSec, pos.x, pos.z, travel) ?? park.at(pos.x, pos.z, travel, a.segment);
          inPark = !!trick || park.nearMeasured(tSec) || park.near(pos.x, pos.z, travel);
          if (inPark) {
            const metersPerS = Math.hypot(dx, dz) / Math.max(0.5, (b.t - a.t) / 1000);
            slowTarget = Math.min(1, TRICK_SPEED / Math.max(1, metersPerS * rate()));
          }
        }
        // drop into slow motion at once (or we'd fly past the feature), ease back out
        slow = slowTarget < slow ? slowTarget : slow + (slowTarget - slow) * (1 - Math.exp(-dt * 2.5));
        if (trick) {
          pos.set(trick.position.x, trick.position.y, trick.position.z);
          yaw = lerpAngle(yaw, trick.heading, 1 - Math.exp(-dt * 20));
        } else if (Math.hypot(dx, dz) > 1) yaw = lerpAngle(yaw, travel, 1 - Math.exp(-dt * 6));
        skier.object.position.copy(pos);
        skier.object.rotation.y = yaw;
        skier.pose(a.activity, advancing ? dt * Math.min(2, speedX) : 0, trick);
        const groundY = built.terrain.yAt(pos.x, pos.z);
        skier.setGroundY(groundY, a.activity !== "lift");
        const groundSpeed = Math.hypot(dx, dz) / Math.max(0.001, (b.t - a.t) / 1000); // real m/s on the snow
        if (advancing && a.activity === "run" && groundSpeed > SPRAY_MIN_SPEED && (!trick || trick.pose === "ride")) {
          const roll = skier.carveRoll();
          sprayAcc += dt * (Math.abs(roll) > 0.14 ? 26 : 10);
          while (sprayAcc >= 1) {
            sprayAcc -= 1;
            emitSpray(pos.x, groundY, pos.z, yaw, roll);
          }
        }
        tickSpray(dt);
        marker.position.copy(pos).add(new THREE.Vector3(0, skier.height + 10, 0));
        if (crew.length) placeCrew(a.t + (b.t - a.t) * (b.p > a.p ? Math.min(1, (playhead - a.p) / (b.p - a.p)) : 0), dt);
        carveGeo.instanceCount = i;
        trailGeo.instanceCount = i;

        // follow: move camera and target together, then ease the camera round behind the skier
        offset.copy(pos).add(new THREE.Vector3(0, 8, 0)).sub(controls.target);
        controls.target.add(offset);
        camera.position.add(offset);
        parkBlend += ((inPark ? 1 : 0) - parkBlend) * (1 - Math.exp(-dt * 2.5));
        if (trick) inPipe = trick.feature === "pipe";
        if (inPark) parkDir = lerpAngle(parkDir, travel, 1 - Math.exp(-dt * 2));
        else parkDir = yaw;
        if (performance.now() - lastUser > 4000 && isPlaying) {
          offset.copy(camera.position).sub(controls.target);
          sph.setFromVector3(offset);
          if (parkBlend < 0.02) normalRadius = sph.radius;
          // Director Mode adds shot variety (hero wide, low chase, orbit sweep, side tracking)
          let targetTheta = (parkBlend > 0.02 ? parkDir : yaw) + Math.PI * (1 - (inPipe ? 0.12 : 0.4) * parkBlend);
          let targetRadius = normalRadius + ((inPipe ? PARK_CAM_DIST * 1.3 : PARK_CAM_DIST) - normalRadius) * parkBlend;
          let targetPhi = sph.phi + ((inPipe ? 0.75 : 1.15) - sph.phi) * (1 - Math.exp(-dt * 2)) * parkBlend;
          if (directorShot && parkBlend < 0.05) {
            if (directorShot.shot === "orbit") {
              targetTheta = yaw + Math.PI + (directorShot.clipFraction - 0.5) * 1.5;
              targetRadius = 310;
              targetPhi = 1.02;
            } else if (directorShot.shot === "side") {
              targetTheta = yaw + Math.PI * 0.65;
              targetRadius = 260;
              targetPhi = 1.12;
            } else if (directorShot.shot === "hero") {
              targetTheta = yaw + Math.PI * 1.15;
              targetRadius = 420;
              targetPhi = 0.92;
            } else {
              targetRadius = 250;
              targetPhi = 1.18;
            }
            sph.radius += (targetRadius - sph.radius) * (1 - Math.exp(-dt * 2));
            sph.phi += (targetPhi - sph.phi) * (1 - Math.exp(-dt * 2));
          } else {
            sph.radius = targetRadius;
            sph.phi = targetPhi;
          }
          sph.theta = lerpAngle(sph.theta, targetTheta, 1 - Math.exp(-dt * (0.7 + 2 * parkBlend)));
          camera.position.copy(controls.target).add(offset.setFromSpherical(sph));
        }
        stationHider.update(camera.position, controls.target);

        hudTimer -= dt;
        if (hudTimer <= 0) {
          hudTimer = 0.12;
          const d = describe(a, i);
          hudNow = {
            clock: ghost ? `${Math.floor(raceElapsedS / 60)}:${String(Math.floor(raceElapsedS % 60)).padStart(2, "0")}` : clockFmt.format(a.t),
            clockMs: a.t,
            ...d,
            verticalFt: Math.round((ghost ? myVerticalM : a.verticalM) * FT),
            run: ghost ? 1 : runNo[i],
            runs: ghost ? 1 : runs,
            caption: directorShot?.caption,
            ghost: ghost
              ? {
                  opponent: ghost.rider.displayName,
                  deltaFt: Math.round((myVerticalM - oppVerticalM) * FT),
                  elapsedS: raceElapsedS,
                  finished: raceElapsedS >= raceTotalS,
                }
              : undefined,
          };
          if (trick) {
            hudNow.trick = { label: trick.trick.label, source: trick.trick.source };
            if (trick.park) hudNow.label = `Skiing ${trick.park}`; // the pipe isn't a named run
          }
          setHud(hudNow);
          setProgress(ghost ? raceElapsedS / raceTotalS : isDirector ? reelTimeS / cut.totalDurationS : playhead / tl.rawLength);
          if (recorder) setRecording({ elapsed: (performance.now() - recordStart) / 1000 });
        }
      });

      engine.current = {
        setPlaying: (v) => {
          if (v) {
            if (ghost && raceElapsedS >= raceTotalS) raceElapsedS = 0;
            else if (isDirector && reelTimeS >= cut.totalDurationS) {
              reelTimeS = 0;
              rewindClips();
            } else if (!ghost && !isDirector && playhead >= tl.rawLength) {
              playhead = 0;
              rewindClips();
            }
          }
          isPlaying = v;
          setPlaying(v);
        },
        seek: (f) => {
          const clamped = Math.max(0, Math.min(1, f));
          if (ghost) raceElapsedS = clamped * raceTotalS;
          else if (isDirector) reelTimeS = clamped * cut.totalDurationS;
          else playhead = clamped * tl.rawLength;
          if (!ghost) rewindClips();
        },
        seekToClock: (ms) => {
          if (ghost || !pts.length) return;
          isDirector = false;
          setDirector(false);
          const pt = pts.find((p) => p.t >= ms) ?? pts[pts.length - 1];
          playhead = pt.p;
          hudTimer = 0;
          rewindClips();
        },
        playClip: (clip) => {
          engine.current?.seekToClock(effectiveClipStartMs(clip));
          openSpotlight(clip);
          isPlaying = true;
          setPlaying(true);
        },
        setSpeed: (v) => (speedX = v),
        setLength: (min) => (lengthS = min * 60),
        setDirector: (v) => {
          isDirector = v;
          reelTimeS = 0;
          playhead = v ? cut.clips[0].fromP : 0;
          rewindClips();
          isPlaying = true;
          setPlaying(true);
        },
        setMood: (m) => stage.setMood(m),
        startRecording: () => {
          const type = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
          if (!type) {
            setRecording({ elapsed: 0, error: "This browser can't record video." });
            return;
          }
          drawComposite();
          chunks = [];
          recorder = new MediaRecorder(comp.captureStream(30), { mimeType: type, videoBitsPerSecond: 5_000_000 });
          recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
          recorder.start(1000);
          recordStart = performance.now();
          raceElapsedS = 0;
          reelTimeS = 0;
          playhead = isDirector ? cut.clips[0].fromP : 0;
          if (!ghost) rewindClips();
          speedX = ghost ? 2 : 1;
          setSpeed(speedX);
          isPlaying = true;
          setPlaying(true);
          setRecording({ elapsed: 0 });
        },
        cancelRecording: () => finishRecording(false),
      };

      return () => {
        finishRecording(false);
        closeSpotlight();
        engine.current = null;
        skier.dispose();
        ghostFig?.dispose();
        ghostTrailGeo?.dispose();
        ghostTrailMat?.dispose();
        crew.forEach((m) => m.fig.dispose());
        carveGeo.dispose();
        carveMat.dispose();
        sprayGeo.dispose();
        sprayMat.dispose();
        sprayMesh.dispose();
        trailGeo.dispose();
        trailMat.dispose();
        stage.dispose();
      };
    }

    return () => {
      disposed = true;
      cleanup();
    };
  }, [slug, track, segments, timeZone, rider, title, companions, ghost, measuredTricks, reloadKey]);

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const total = ghost ? ghostTotalS : director ? directorTotalS : lengthMin * 60;
  const trackStartMs = track.t0;
  const trackEndMs = track.t0 + (track.pts.at(-1)?.[0] ?? 0) * 1000;
  const clipClockFmt = useMemo(() => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone }), [timeZone]);

  // ── Auto-Cut Spotlight lifecycle ──
  const endSpotlight = useCallback(() => {
    spotlightActiveRef.current = false; // the flyover resumes from the exact spot it held
    setSpotlight(null);
  }, []);
  const spotlightKey = spotlight ? `${spotlight.clip.id}:${spotlight.startedAtWallMs}` : null;
  // Main Play/Pause also drives the clip: pause the video / freeze the photo timer, and resume.
  useEffect(() => {
    if (!spotlightKey) return;
    const el = spotlightMediaRef.current;
    const clock = spotlightClockRef.current;
    if (playing) {
      if (clock.pausedAt !== null) {
        clock.pausedMs += performance.now() - clock.pausedAt;
        clock.pausedAt = null;
      }
      if (el instanceof HTMLVideoElement) playWithAudioFallback(el, () => setClipMuted(true));
      else el?.getAnimations().forEach((a) => a.play());
    } else {
      clock.pausedAt ??= performance.now();
      if (el instanceof HTMLVideoElement) el.pause();
      else el?.getAnimations().forEach((a) => a.pause());
    }
  }, [playing, spotlightKey]);
  // Progress bar + auto-close once the clip has had its real-time moment.
  useEffect(() => {
    if (!spotlight || !playing) return;
    const id = window.setInterval(() => {
      const clock = spotlightClockRef.current;
      const elapsed = spotlightElapsedS(spotlight, spotlightMediaRef.current, clock);
      setSpotlightPct(Math.min(1, elapsed / Math.max(0.1, spotlight.durationS)));
      const wallS = (performance.now() - spotlight.startedAtWallMs - clock.pausedMs) / 1000;
      // a video that never loads (unsupported codec) must not hold the replay hostage
      if (elapsed >= spotlight.durationS || wallS > spotlight.durationS + 8) endSpotlight();
    }, 100);
    return () => window.clearInterval(id);
  }, [spotlight, playing, endSpotlight]);

  function toggleClipMuted() {
    const next = !clipMuted;
    setClipMuted(next);
    const el = spotlightMediaRef.current;
    if (el instanceof HTMLVideoElement) {
      el.muted = next;
      if (!next && playing) el.play().catch(() => {});
    }
  }

  function setClipPlayS(id: string, mediaDurationS: number) {
    const playS = spotlightPlayS("video", mediaDurationS);
    setClips((prev) => prev.map((c) => (c.id === id && c.maxPlayS !== playS ? { ...c, maxPlayS: playS } : c)));
    setSpotlight((s) => (s && s.clip.id === id && s.durationS !== playS ? { ...s, durationS: playS } : s));
  }

  /** Read a dropped video's length up front so its Spotlight runs exactly as long as the clip (≤12s). */
  function probeVideoDuration(clip: SyncedClip) {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => {
      setClipPlayS(clip.id, v.duration);
      v.removeAttribute("src");
      v.load();
    };
    v.src = clip.url;
  }

  function onAddClips(files: FileList | null) {
    if (!files || !files.length) return;
    const added: SyncedClip[] = [];
    Array.from(files).forEach((file, idx) => {
      const isVid = file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
      const isImg = file.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|heic)$/i.test(file.name);
      if (!isVid && !isImg) return;
      const m = matchClipToDay(file.lastModified, trackStartMs, trackEndMs, segments, clips.length + idx);
      const kind = isVid ? "video" : "image";
      added.push({
        id: `${Date.now()}-${idx}-${file.name}`,
        name: file.name,
        url: URL.createObjectURL(file),
        kind,
        startMs: m.startMs,
        durationS: isVid ? 18 : 10,
        matchedBy: m.matchedBy,
        nudgeS: 0,
        maxPlayS: spotlightPlayS(kind),
      });
    });
    if (!added.length) return;
    setClips((prev) => [...prev, ...added].sort((a, b) => a.startMs - b.startMs));
    added.filter((c) => c.kind === "video").forEach(probeVideoDuration);
  }

  function nudgeSync(id: string, deltaS: number) {
    const target = clips.find((c) => c.id === id);
    if (!target) return;
    const next = nudgeClip(target, deltaS);
    setClips((prev) => prev.map((c) => (c.id === id ? next : c)));
    // nudged ahead of the playhead → let it fire again when the replay gets there
    if (hud && effectiveClipStartMs(next) > hud.clockMs) playedClipIdsRef.current.delete(id);
  }

  function removeClip(id: string) {
    if (spotlight?.clip.id === id) endSpotlight();
    playedClipIdsRef.current.delete(id);
    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((c) => c.id !== id);
    });
  }

  return (
    <div className="space-y-3">
      <div className={portrait ? "flex justify-center" : ""}>
        <div
          data-replay
          className={`relative overflow-hidden rounded-2xl border border-line bg-gradient-to-b from-[#4f8ad1] via-[#9bc8ec] to-[#eaf2fa] shadow-card transition-all ${
            portrait ? "aspect-[9/16] h-[74vh] max-h-[760px] min-h-[460px]" : "h-[68vh] min-h-[420px] w-full"
          }`}
        >
          <div ref={host} className="absolute inset-0" />
          {status !== "ready" && (
            <div className="absolute inset-0 flex items-center justify-center text-ink-soft">
              <span className="flex flex-col items-center gap-2">
                {status === "loading" ? <span className="animate-pulse text-sm text-[#5d6678]">Loading replay…</span> : <span className="text-sm text-[#5d6678]">Couldn&apos;t load the replay.</span>}
                <MapModeToggle />
              </span>
            </div>
          )}
          {contextLost && (
            <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-bg/92 px-6 text-center">
              <p className="text-sm font-medium text-ink">3D paused by device memory</p>
              <p className="max-w-xs text-xs text-ink-soft">Reload the replay or switch to 2D Lite for lighter playback.</p>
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
          {hud && (
            <div className="pointer-events-none absolute top-3 left-3 max-w-[calc(100%-24px)] rounded-xl border border-line bg-bg/90 px-2.5 py-2 shadow-xl sm:px-4 sm:py-3 md:bg-bg/80 md:backdrop-blur">
              <div className="flex items-center gap-2">
                <span className="num text-lg font-semibold sm:text-2xl">{hud.clock}</span>
                {ghost && (
                  <span className="chip px-2! py-0.5! text-xs! text-accent">
                    <Swords size={10} aria-hidden /> Ghost race
                  </span>
                )}
                {director && !ghost && (
                  <span className="chip px-2! py-0.5! text-xs! text-accent">
                    <Film size={10} aria-hidden /> Director Cut
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-sm">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: hud.icon }} aria-hidden /> <span className="truncate">{hud.label}</span>
              </div>
              <div className="num mt-1 text-xs text-ink-soft">
                {hud.verticalFt.toLocaleString()} ft{!ghost && ` · run ${hud.run} of ${hud.runs}`}
              </div>
              {hud.caption && <div className="mt-1.5 border-t border-line pt-1.5 text-xs font-semibold text-accent">{hud.caption}</div>}
              {hud.ghost && (
                <div className="mt-2 border-t border-line pt-2 text-xs font-semibold">
                  <span className={hud.ghost.deltaFt >= 0 ? "text-good" : "text-[#ff7a59]"}>
                    {hud.ghost.deltaFt >= 0 ? "Ahead" : "Behind"} by {Math.abs(hud.ghost.deltaFt)} ft
                  </span>{" "}
                  <span className="font-normal text-ink-soft">vs {hud.ghost.opponent}</span>
                </div>
              )}
              {hud.trick && (
                <div className="mt-2 flex items-center gap-2 border-t border-line pt-2">
                  <span className="text-sm font-semibold text-accent">{hud.trick.label}</span>
                  {hud.trick.source === "measured" ? (
                    <span className="rounded-md border border-good/40 bg-good/15 px-1.5 py-0.5 text-xs font-semibold text-good">
                      measured IMU
                    </span>
                  ) : (
                    <span className="chip px-1.5! py-0! text-xs!" title="GPS shows you skied the park, not which features or spins. Tricks are illustrative until we can measure them.">
                      simulated
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          {recording && (
            <div className="absolute top-3 right-3 z-30 flex items-center gap-2 rounded-lg border border-line bg-bg/85 py-1 pr-1 pl-3 text-sm shadow-xl backdrop-blur">
              {recording.error ? (
                <span className="text-bad">{recording.error}</span>
              ) : (
                <>
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#e5484d]" aria-hidden />
                  Recording {fmt(recording.elapsed)} / {fmt(total)}
                </>
              )}
              <button type="button" className="rounded-md px-2.5 py-1 text-ink-soft hover:bg-raised" onClick={() => (recording.error ? setRecording(null) : engine.current?.cancelRecording())}>
                {recording.error ? "OK" : "Cancel"}
              </button>
            </div>
          )}
          {/* Auto-Cut Spotlight: the synced clip takes the full frame while the 3D flyover holds its spot */}
          {spotlight && (
            <div className="absolute inset-0 z-20 overflow-hidden bg-black" role="region" aria-label={`Clip: ${spotlight.clip.name}`}>
              {spotlight.clip.kind === "video" ? (
                <video
                  key={spotlightKey}
                  ref={(el) => {
                    spotlightMediaRef.current = el;
                  }}
                  src={spotlight.clip.url}
                  muted={clipMuted}
                  playsInline
                  onLoadedMetadata={(e) => setClipPlayS(spotlight.clip.id, e.currentTarget.duration)}
                  onEnded={endSpotlight}
                  onError={endSpotlight}
                  className="h-full w-full object-cover"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={spotlightKey}
                  ref={(el) => {
                    spotlightMediaRef.current = el;
                    // slow Ken Burns push-in over the photo's hold (paused/resumed with the replay)
                    if (el && !el.getAnimations().length) {
                      el.animate([{ transform: "scale(1)" }, { transform: `scale(${KEN_BURNS_SCALE})` }], {
                        duration: spotlight.durationS * 1000,
                        easing: "ease-out",
                        fill: "forwards",
                      });
                    }
                  }}
                  src={spotlight.clip.url}
                  alt={spotlight.clip.name}
                  className="h-full w-full object-cover will-change-transform"
                />
              )}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/55 to-transparent" aria-hidden />
              {hud && (
                <div className="pointer-events-none absolute top-3 left-3 flex max-w-[calc(100%-8.5rem)] items-center gap-2.5 rounded-full border border-white/10 bg-bg/70 py-1.5 pr-3 pl-1.5 text-xs shadow-xl backdrop-blur">
                  <span className="shrink-0 rounded-full bg-accent-dim px-2 py-0.5 text-xs font-semibold tracking-wide text-accent">
                    CLIP · {spotlight.clip.matchedBy === "timestamp" ? "Time synced" : "Run snap"}
                  </span>
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: hud.icon }} aria-hidden />
                  <span className="truncate font-medium text-ink">{hud.label}</span>
                  <span className="num shrink-0 text-ink-soft">{hud.clock}</span>
                  <span className="num hidden shrink-0 text-ink-soft sm:inline">{hud.verticalFt.toLocaleString()} ft</span>
                </div>
              )}
              <div className={`absolute right-3 flex items-center gap-1.5 ${recording ? "top-14" : "top-3"}`}>
                {spotlight.clip.kind === "video" && (
                  <button
                    type="button"
                    onClick={toggleClipMuted}
                    aria-label={clipMuted ? "Unmute clip" : "Mute clip"}
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-bg/70 text-ink shadow-xl backdrop-blur hover:bg-bg/90"
                  >
                    {clipMuted ? <VolumeX size={15} aria-hidden /> : <Volume2 size={15} aria-hidden />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={endSpotlight}
                  className="flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-bg/70 px-3 text-xs font-semibold text-ink shadow-xl backdrop-blur hover:bg-bg/90"
                >
                  <SkipForward size={13} aria-hidden /> Back to 3D
                </button>
              </div>
              <div className="pointer-events-none absolute right-3 bottom-4 left-3 truncate text-xs font-medium text-white/80 drop-shadow">{spotlight.clip.name}</div>
              <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15" aria-hidden>
                <div className="h-full bg-accent transition-[width] duration-100 ease-linear" style={{ width: `${spotlightPct * 100}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>

      {status === "ready" && (
        <div className="card flex flex-wrap items-center gap-2.5 p-3">
          <button
            type="button"
            className="btn-primary h-10 w-10 px-0! py-0!"
            onClick={() => engine.current?.setPlaying(!playing)}
            aria-label={playing ? "Pause" : "Play"}
            disabled={!!recording && !recording.error}
          >
            {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </button>
          <div className="relative flex min-w-36 flex-1 items-center">
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(progress * 1000)}
              onChange={(e) => engine.current?.seek(Number(e.target.value) / 1000)}
              className="w-full accent-[#5cc8ff]"
              aria-label="Replay position"
              disabled={!!recording && !recording.error}
            />
            {/* synced clip pins (the Director Cut reel isn't a day axis, so they only show on the full day) */}
            {!ghost && !director && clips.length > 0 && (
              <div className="pointer-events-none absolute inset-x-2 top-1/2 h-0" aria-hidden>
                {clips.map((c) => (
                  <span
                    key={c.id}
                    className="absolute -top-[3px] h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-speed ring-2 ring-surface"
                    style={{ left: `${(clockToProgress ? clockToProgress(effectiveClipStartMs(c)) : clipTimelineFraction(c, trackStartMs, trackEndMs)) * 100}%` }}
                  />
                ))}
              </div>
            )}
          </div>
          <span className="num w-24 text-sm text-ink-soft">
            {fmt(progress * total)} / {fmt(total)}
          </span>
          <button
            type="button"
            className="btn-ghost px-3! py-1.5!"
            onClick={() => {
              const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
              setSpeed(next);
              engine.current?.setSpeed(next);
            }}
            aria-label="Playback speed"
            disabled={!!recording && !recording.error}
          >
            {speed}×
          </button>
          {!ghost && (
            <button
              type="button"
              className={`btn-ghost px-3! py-1.5! ${director ? "border-accent/50! bg-accent-dim! text-accent!" : ""}`}
              onClick={() => {
                const next = !director;
                setDirector(next);
                engine.current?.setDirector(next);
              }}
              disabled={!!recording && !recording.error}
              title="Auto-cut to the top 3–4 standout runs (~40s reel)"
            >
              <Film size={14} aria-hidden /> {director ? "Director Cut" : "Full day"}
            </button>
          )}
          <button
            type="button"
            className={`btn-ghost px-3! py-1.5! ${portrait ? "border-accent/50! bg-accent-dim! text-accent!" : ""}`}
            onClick={() => setPortrait((p) => !p)}
            disabled={!!recording && !recording.error}
            title="Switch between Landscape (16:9) and Vertical Reels (9:16)"
          >
            {portrait ? <RectangleVertical size={14} aria-hidden /> : <RectangleHorizontal size={14} aria-hidden />}
            {portrait ? "9:16" : "16:9"}
          </button>
          {!ghost && !director && (
            <label className="flex items-center gap-1.5 text-sm text-ink-soft">
              Length
              <select
                value={lengthMin}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setLengthMin(v);
                  engine.current?.setLength(v);
                }}
                className="rounded-lg border border-line bg-raised px-2 py-1.5 text-ink"
                disabled={!!recording && !recording.error}
              >
                {LENGTHS_MIN.map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-raised p-0.5" role="group" aria-label="Lighting mood">
            {MOOD_LIST.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMood(m);
                  engine.current?.setMood(m);
                }}
                aria-pressed={mood === m}
                title={MOODS[m].label}
                disabled={!!recording && !recording.error}
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${mood === m ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: MOODS[m].swatch }} aria-hidden />
                <span className="hidden lg:inline">{MOODS[m].label}</span>
              </button>
            ))}
          </div>
          {!ghost && (
            <>
              <input
                ref={clipInputRef}
                type="file"
                accept="video/*,image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  onAddClips(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="btn-ghost px-3! py-1.5!"
                onClick={() => clipInputRef.current?.click()}
                disabled={!!recording && !recording.error}
                title="Drop GoPro, Insta360, or phone clips: the replay auto-cuts to each one at the moment it was shot"
              >
                <Video size={13} aria-hidden /> Sync clip
              </button>
            </>
          )}
          <button type="button" className="btn-ghost px-3! py-1.5!" onClick={() => engine.current?.startRecording()} disabled={!!recording && !recording.error}>
            <Circle size={10} fill="var(--color-bad)" className="text-bad" /> {portrait ? "Record 9:16" : "Record video"}
          </button>
          <MapModeToggle variant="card" />
        </div>
      )}
      {clips.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs text-ink-faint">
            <span className="h-1.5 w-1.5 rounded-full bg-speed" aria-hidden /> Auto-Cut clips: the replay cuts to each one at the moment it was shot
          </div>
          <ul className="flex flex-wrap gap-2 text-xs">
            {clips.map((c) => {
              const live = spotlight?.clip.id === c.id;
              const busy = !!recording && !recording.error;
              return (
                <li key={c.id} className={`inline-flex items-center gap-2 rounded-lg border bg-surface py-1 pr-1.5 pl-2.5 ${live ? "border-accent/50" : "border-line"}`}>
                  <span className="max-w-40 truncate font-medium text-ink" title={c.name}>
                    {c.name}
                  </span>
                  <span className="shrink-0 rounded-md bg-accent-dim px-1.5 py-0.5 text-xs font-semibold text-accent">{c.matchedBy === "timestamp" ? "Time synced" : "Run snap"}</span>
                  <span className="num shrink-0 text-ink-soft">
                    {clipClockFmt.format(effectiveClipStartMs(c))}
                    {c.nudgeS !== 0 && <span className="ml-1 text-speed">{c.nudgeS > 0 ? `+${c.nudgeS}` : c.nudgeS}s</span>}
                  </span>
                  <span className="inline-flex shrink-0 items-center rounded-md border border-line" role="group" aria-label={`Nudge sync for ${c.name}`}>
                    <button type="button" onClick={() => nudgeSync(c.id, -NUDGE_STEP_S)} disabled={busy} className="num px-1.5 py-0.5 text-ink-soft hover:bg-hover hover:text-ink" title="Clip plays 5s earlier">
                      -{NUDGE_STEP_S}s
                    </button>
                    <button type="button" onClick={() => nudgeSync(c.id, NUDGE_STEP_S)} disabled={busy} className="num border-l border-line px-1.5 py-0.5 text-ink-soft hover:bg-hover hover:text-ink" title="Clip plays 5s later">
                      +{NUDGE_STEP_S}s
                    </button>
                  </span>
                  <button
                    type="button"
                    onClick={() => engine.current?.playClip(c)}
                    disabled={busy}
                    aria-label={`Play ${c.name}`}
                    title="Jump here and play the clip"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-accent hover:bg-accent-dim"
                  >
                    <Play size={11} fill="currentColor" aria-hidden />
                  </button>
                  <button type="button" onClick={() => removeClip(c.id)} aria-label={`Remove ${c.name}`} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-faint hover:bg-hover hover:text-bad">
                    <X size={12} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
