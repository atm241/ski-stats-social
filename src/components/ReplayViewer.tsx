"use client";

import { Circle, Film, Pause, Play, RectangleHorizontal, RectangleVertical, Swords, Video, X } from "lucide-react";
import { initials } from "@/lib/avatars";
import { useEffect, useRef, useState } from "react";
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
import { activeClipAtClock, matchClipToDay, type SyncedClip } from "@/lib/mountain/mediaSync";
import { createOccluderHider } from "@/lib/mountain/occlusion";
import { createParkTricks, type TrickFrame } from "@/lib/mountain/park";
import { type Activity, buildTimeline, indexAt, type ReplayPoint } from "@/lib/mountain/replay";
import { createSkier } from "@/lib/mountain/skier";
import { createStage, isMobileGpu, MOOD_LIST, MOODS, type MountainMood } from "@/lib/mountain/stage";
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
  const pipMediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const clipsRef = useRef<SyncedClip[]>([]);
  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);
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
      .catch((e) => {
        console.error(e);
        if (!disposed) setStatus("error");
      });

    function mount(el: HTMLDivElement, data: MountainData) {
      const mobile = isMobileGpu();
      const built = buildMountainScene(data, { mobile });
      const stage = createStage(el, built, { mobile });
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
        bubble.className = "flex items-center gap-1.5 rounded-full border border-white/10 bg-[#090b10]/80 py-0.5 pr-2.5 pl-0.5 text-xs font-medium text-[#e8edf5] shadow-lg backdrop-blur whitespace-nowrap";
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
          m.fig.pose(a.activity, isPlaying ? dt * Math.min(2, speedX) : 0, null);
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
        const srcAspect = src.width / Math.max(1, src.height);
        const dstAspect = w / Math.max(1, h);
        let sx = 0;
        let sy = 0;
        let sw = src.width;
        let sh = src.height;
        if (srcAspect > dstAspect) {
          sw = Math.round(src.height * dstAspect);
          sx = Math.round((src.width - sw) / 2);
        } else if (srcAspect < dstAspect) {
          sh = Math.round(src.width / dstAspect);
          sy = Math.round((src.height - sh) / 2);
        }
        ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
        if (!hudNow) return;
        const u = w / (vertical ? 720 : 1280);
        ctx.save();
        const font = "Geist, ui-sans-serif, system-ui, sans-serif";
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
        // Burn active Action-Cam / Phone PiP clip into the exported video when present
        const pipEl = pipMediaRef.current;
        if (pipEl) {
          const ready = pipEl instanceof HTMLVideoElement ? pipEl.readyState >= 2 : pipEl.complete && pipEl.naturalWidth > 0;
          if (ready) {
            const pipW = vertical ? 240 * u : 310 * u;
            const pipH = Math.round(pipW * (9 / 16));
            const pipX = w - pipW - 24 * u;
            const pipY = h - pipH - 70 * u;
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(pipX, pipY, pipW, pipH, 12 * u);
            ctx.clip();
            ctx.drawImage(pipEl, pipX, pipY, pipW, pipH);
            ctx.restore();
            ctx.strokeStyle = "rgba(255,255,255,0.28)";
            ctx.lineWidth = 2 * u;
            ctx.beginPath();
            ctx.roundRect(pipX, pipY, pipW, pipH, 12 * u);
            ctx.stroke();
          }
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

      stage.onFrame((dt) => {
        let i = 0;
        let a = pts[0];
        let b = pts[Math.min(1, n - 1)];
        let myVerticalM = 0;
        let oppVerticalM = 0;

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
          if (isPlaying) {
            reelTimeS = Math.min(cut.totalDurationS, reelTimeS + dt * speedX * slow);
            if (reelTimeS >= cut.totalDurationS) {
              isPlaying = false;
              setPlaying(false);
              if (recorder) finishRecording(true);
            }
          }
          const mapped = sampleDirectorCut(cut, reelTimeS);
          playhead = mapped.p;
          directorShot = { shot: mapped.clip.shot, caption: mapped.clip.caption, clipFraction: mapped.clipFraction };
          const sampled = sampleAt(playhead);
          i = sampled.i;
          a = sampled.a;
          b = sampled.b;
        } else {
          directorShot = null;
          if (isPlaying) {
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
        skier.pose(a.activity, isPlaying ? dt * Math.min(2, speedX) : 0, trick);
        const groundY = built.terrain.yAt(pos.x, pos.z);
        skier.setGroundY(groundY, a.activity !== "lift");
        const groundSpeed = Math.hypot(dx, dz) / Math.max(0.001, (b.t - a.t) / 1000); // real m/s on the snow
        if (isPlaying && a.activity === "run" && groundSpeed > SPRAY_MIN_SPEED && (!trick || trick.pose === "ride")) {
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
            else if (isDirector && reelTimeS >= cut.totalDurationS) reelTimeS = 0;
            else if (!ghost && !isDirector && playhead >= tl.rawLength) playhead = 0;
          }
          isPlaying = v;
          setPlaying(v);
        },
        seek: (f) => {
          const clamped = Math.max(0, Math.min(1, f));
          if (ghost) raceElapsedS = clamped * raceTotalS;
          else if (isDirector) reelTimeS = clamped * cut.totalDurationS;
          else playhead = clamped * tl.rawLength;
        },
        seekToClock: (ms) => {
          if (ghost || !pts.length) return;
          isDirector = false;
          setDirector(false);
          const pt = pts.find((p) => p.t >= ms) ?? pts[pts.length - 1];
          playhead = pt.p;
          hudTimer = 0;
        },
        setSpeed: (v) => (speedX = v),
        setLength: (min) => (lengthS = min * 60),
        setDirector: (v) => {
          isDirector = v;
          reelTimeS = 0;
          playhead = v ? cut.clips[0].fromP : 0;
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
  }, [slug, track, segments, timeZone, rider, title, companions, ghost, measuredTricks]);

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const total = ghost ? ghostTotalS : director ? directorTotalS : lengthMin * 60;
  const activeClip = hud ? activeClipAtClock(clips, hud.clockMs) : null;
  const activeClipId = activeClip?.clip.id ?? null;
  useEffect(() => {
    const el = pipMediaRef.current;
    if (!(el instanceof HTMLVideoElement)) return;
    if (playing) el.play().catch(() => {});
    else el.pause();
  }, [playing, activeClipId]);

  function onAddClips(files: FileList | null) {
    if (!files || !files.length) return;
    const startMs = track.t0;
    const endMs = track.t0 + (track.pts.at(-1)?.[0] ?? 0) * 1000;
    const added: SyncedClip[] = [];
    Array.from(files).forEach((file, idx) => {
      const isVid = file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
      const isImg = file.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|heic)$/i.test(file.name);
      if (!isVid && !isImg) return;
      const m = matchClipToDay(file.lastModified, startMs, endMs, segments, clips.length + idx);
      added.push({
        id: `${Date.now()}-${idx}-${file.name}`,
        name: file.name,
        url: URL.createObjectURL(file),
        kind: isVid ? "video" : "image",
        startMs: m.startMs,
        durationS: isVid ? 18 : 10,
        matchedBy: m.matchedBy,
      });
    });
    if (added.length) setClips((prev) => [...prev, ...added].sort((a, b) => a.startMs - b.startMs));
  }

  function removeClip(id: string) {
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
          {hud && (
            <div className="pointer-events-none absolute top-3 left-3 max-w-[calc(100%-24px)] rounded-xl border border-white/10 bg-bg/80 px-4 py-3 shadow-xl backdrop-blur">
              <div className="flex items-center gap-2">
                <span className="num text-2xl font-semibold">{hud.clock}</span>
                {ghost && (
                  <span className="chip px-2! py-0.5! text-[10px]! text-accent">
                    <Swords size={10} aria-hidden /> Ghost race
                  </span>
                )}
                {director && !ghost && (
                  <span className="chip px-2! py-0.5! text-[10px]! text-accent">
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
              {hud.caption && <div className="mt-1.5 border-t border-white/10 pt-1.5 text-xs font-semibold text-accent">{hud.caption}</div>}
              {hud.ghost && (
                <div className="mt-2 border-t border-white/10 pt-2 text-xs font-semibold">
                  <span className={hud.ghost.deltaFt >= 0 ? "text-good" : "text-[#ff7a59]"}>
                    {hud.ghost.deltaFt >= 0 ? "Ahead" : "Behind"} by {Math.abs(hud.ghost.deltaFt)} ft
                  </span>{" "}
                  <span className="font-normal text-ink-soft">vs {hud.ghost.opponent}</span>
                </div>
              )}
              {hud.trick && (
                <div className="mt-2 flex items-center gap-2 border-t border-white/10 pt-2">
                  <span className="text-sm font-semibold text-accent">{hud.trick.label}</span>
                  {hud.trick.source === "measured" ? (
                    <span className="rounded-md border border-good/40 bg-good/15 px-1.5 py-0.5 text-[10px] font-semibold text-good">
                      measured IMU
                    </span>
                  ) : (
                    <span className="chip px-1.5! py-0! text-[10px]!" title="GPS shows you skied the park, not which features or spins. Tricks are illustrative until we can measure them.">
                      simulated
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          {recording && (
            <div className="absolute top-3 right-3 flex items-center gap-2 rounded-lg border border-white/10 bg-bg/85 py-1 pr-1 pl-3 text-sm shadow-xl backdrop-blur">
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
          {/* Synced Action-Cam / Phone Video Picture-in-Picture overlay */}
          {activeClip && (
            <div className="absolute right-3 bottom-3 z-20 w-52 overflow-hidden rounded-xl border border-white/20 bg-bg/90 shadow-2xl backdrop-blur sm:w-64">
              {activeClip.clip.kind === "video" ? (
                <video
                  key={activeClip.clip.id}
                  ref={(el) => {
                    pipMediaRef.current = el;
                  }}
                  src={activeClip.clip.url}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="aspect-video w-full object-cover"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  ref={(el) => {
                    pipMediaRef.current = el;
                  }}
                  src={activeClip.clip.url}
                  alt={activeClip.clip.name}
                  className="aspect-video w-full object-cover"
                />
              )}
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                <span className="truncate font-medium text-ink">{activeClip.clip.name}</span>
                <span className="shrink-0 text-accent">{activeClip.clip.matchedBy === "timestamp" ? "Time synced" : "Run snap"}</span>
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
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            onChange={(e) => engine.current?.seek(Number(e.target.value) / 1000)}
            className="min-w-36 flex-1 accent-[#5cc8ff]"
            aria-label="Replay position"
            disabled={!!recording && !recording.error}
          />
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
                title="Drop GoPro, Insta360, or phone clips to auto-sync PiP onto the 3D replay"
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
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-ink-faint">Synced action-cam clips:</span>
          {clips.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1">
              <button type="button" onClick={() => engine.current?.seekToClock(c.startMs)} className="font-medium text-accent hover:underline">
                {c.name}
              </button>
              <span className="text-[10px] text-ink-faint">({c.matchedBy === "timestamp" ? "time" : "run"})</span>
              <button type="button" onClick={() => removeClip(c.id)} aria-label={`Remove ${c.name}`} className="text-ink-faint hover:text-bad">
                <X size={11} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
