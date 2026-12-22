import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { DIFFICULTY, type MountainScene } from "./buildScene";
import { createAdaptiveResolution } from "./resolution";
import { solarLightAt } from "./solar";
import { SKY_GLSL } from "./surface";

const FT = 3.28084;
/** Line names show once the camera is this close (m): zoomed in on an area, not the whole-resort view. */
const LINE_LABEL_DIST = 2600;
const LINE_LABEL_DIST_SQ = LINE_LABEL_DIST * LINE_LABEL_DIST;
/** How close to the side of the screen (px) phone browsers listen for a swipe back. */
const EDGE_PX = 32;
/** The opening spin stops by itself: drawing forever only heats the device up. */
const SPIN_MS = 25_000;
/** Angle between the opening view and the mood lighting's sun: enough to the side to model the ridges. */
const SUN_ASIDE = 1.05;

export interface FrameSchedulerOptions {
  schedule: (cb: (now: number) => void) => number;
  cancel: (id: number) => void;
  now: () => number;
  isHidden: () => boolean;
  continuous: boolean;
  /** Runs one frame; returns true if animation/damping still needs another frame. */
  tick: (dt: number) => boolean;
  /** Called once when an on-demand burst settles to idle. */
  onSettled?: () => void;
}

/** Single-flight rAF scheduler: guards against synchronous re-entrant requestRender() calls inside tick(). */
export function createFrameScheduler(opts: FrameSchedulerOptions) {
  let frame = 0;
  let inLoop = false;
  let dirty = false;
  let interacting = false;
  let paused = false;
  let disposed = false;
  let last = opts.now();

  const run = (t: number) => {
    frame = 0;
    if (disposed || paused || opts.isHidden()) return;
    inLoop = true;
    let keepGoing = false;
    try {
      const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
      last = t;
      dirty = false;
      const tickKeep = opts.tick(dt);
      keepGoing = opts.continuous || interacting || tickKeep || dirty;
      if (!keepGoing) opts.onSettled?.();
    } finally {
      inLoop = false;
    }
    if (!disposed && !paused && !opts.isHidden() && keepGoing && frame === 0) {
      frame = opts.schedule(run);
    }
  };

  const requestRender = () => {
    dirty = true;
    if (disposed || paused || inLoop || frame !== 0 || opts.isHidden()) return;
    last = opts.now();
    frame = opts.schedule(run);
  };

  const setInteracting = (active: boolean) => {
    interacting = active;
    requestRender();
  };

  const setPaused = (next: boolean) => {
    paused = next;
    if (next && frame !== 0) {
      opts.cancel(frame);
      frame = 0;
    } else if (!next && (opts.continuous || dirty || interacting)) {
      requestRender();
    }
  };

  const onVisibilityChange = () => {
    if (!opts.isHidden() && !paused && (opts.continuous || interacting || dirty)) {
      requestRender();
    }
  };

  const dispose = () => {
    disposed = true;
    if (frame !== 0) {
      opts.cancel(frame);
      frame = 0;
    }
  };

  return { requestRender, setInteracting, setPaused, onVisibilityChange, dispose };
}

export type MountainMood = "bluebird" | "alpenglow" | "golden" | "storm";

interface MoodConfig {
  label: string;
  swatch: string;
  zenith: string;
  mid: string;
  horizon: string;
  mist: string;
  /** haze distance as a multiple of the resort's size: smaller = thicker air */
  haze: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  /** how high the sun stands, degrees; it always comes over the shoulder of the opening view */
  sunAlt: number;
  exposure: number;
}

export const MOODS: Record<MountainMood, MoodConfig> = {
  bluebird: {
    label: "Bluebird",
    swatch: "#4f94d4",
    zenith: "#2f66ad",
    mid: "#86b4de",
    horizon: "#dbe6f0",
    mist: "#c6d7e8",
    haze: 5,
    hemiSky: "#b7cdf0",
    hemiGround: "#c3cbd8",
    hemiIntensity: 1.6,
    sunColor: "#fff1dc",
    sunIntensity: 3.1,
    sunAlt: 35,
    exposure: 1,
  },
  alpenglow: {
    label: "Alpenglow",
    swatch: "#f28c7d",
    zenith: "#3a4a78",
    mid: "#a98bab",
    horizon: "#f0c3ab",
    mist: "#9a92b4",
    haze: 4,
    hemiSky: "#a7a6da",
    hemiGround: "#b7a4b8",
    hemiIntensity: 1.35,
    sunColor: "#ff9d72",
    sunIntensity: 3.6,
    sunAlt: 15,
    exposure: 1,
  },
  golden: {
    label: "Golden Hour",
    swatch: "#f5b864",
    zenith: "#3b6ba8",
    mid: "#a3bdd2",
    horizon: "#f3dfc1",
    mist: "#bfc3d0",
    haze: 4.4,
    hemiSky: "#a8bfe6",
    hemiGround: "#c9c2bd",
    hemiIntensity: 1.4,
    sunColor: "#ffc98a",
    sunIntensity: 3.4,
    sunAlt: 21,
    exposure: 1,
  },
  storm: {
    label: "Powder Storm",
    swatch: "#8ca2ba",
    zenith: "#8e9cac",
    mid: "#aebac7",
    horizon: "#ccd4dc",
    mist: "#bfc8d1",
    haze: 1.7,
    hemiSky: "#d3dce8",
    hemiGround: "#b4bec9",
    hemiIntensity: 2.2,
    sunColor: "#eef2f7",
    sunIntensity: 0.9,
    sunAlt: 55,
    exposure: 1,
  },
};

export const MOOD_LIST: MountainMood[] = ["bluebird", "alpenglow", "golden", "storm"];

export interface StageOptions {
  /** Cap the pixel ratio at 1.5 (2 on desktop) for smooth phones and low GPU memory. */
  mobile?: boolean;
  mood?: MountainMood;
  /** Keep a continuous 60 fps loop (true by default for Replay playback/export). Pass false for render-on-demand explorers. */
  continuous?: boolean;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  /** The opening spin stopped by itself. */
  onSpinEnd?: () => void;
}

/** Heuristic for mobile browsers and Expo WKWebView where GPU memory and heat are tight. */
export function isMobileGpu(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth < 768 || navigator.maxTouchPoints > 1 || "ReactNativeWebView" in window;
}

/**
 * Renderer, gradient sky, 4 lighting moods, sun and terrain shadows, orbit controls, peak/line labels, and the render loop around a built mountain.
 */
export function createStage(el: HTMLElement, built: MountainScene, opts: StageOptions = {}) {
  const { terrain } = built;
  const span = Math.max(terrain.widthM, terrain.depthM);
  const initialMood = opts.mood ?? "bluebird";
  const cfg0 = MOODS[initialMood];

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: opts.mobile ? "default" : "high-performance" });
  const fullRatio = Math.min(window.devicePixelRatio, opts.mobile ? 1.5 : 2);
  const resolution = createAdaptiveResolution({ max: fullRatio, min: Math.min(fullRatio, 0.8) });
  renderer.setPixelRatio(fullRatio);
  // Neutral keeps sunlit snow white; filmic curves grey it
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = cfg0.exposure;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "none";
  el.appendChild(renderer.domElement);
  // In a phone browser, a drag that starts by the screen's edge moves the map instead of going back a page.
  const onEdgeTouch = (e: TouchEvent) => {
    const x = e.touches[0]?.clientX ?? 0;
    if (e.cancelable && (x < EDGE_PX || x > window.innerWidth - EDGE_PX)) e.preventDefault();
  };
  renderer.domElement.addEventListener("touchstart", onEdgeTouch, { passive: false });

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.inset = "0";
  labelRenderer.domElement.style.pointerEvents = "none";
  labelRenderer.domElement.style.isolation = "isolate"; // keep its per-label z-indexes under the overlay panels
  el.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  scene.add(built.root);
  const sky = built.surface.uniforms;

  // Sky dome: drawn at infinity around the camera, so it can never be clipped or flown out of
  const skyGeo = new THREE.SphereGeometry(1, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uZenith: sky.uZenith, uMid: sky.uMid, uHorizon: sky.uHorizon, uMist: sky.uMist },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
      }
    `,
    fragmentShader: `
      ${SKY_GLSL}
      varying vec3 vDir;
      void main() {
        gl_FragColor = vec4(alpineSky(normalize(vDir)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = 10; // after the mountain, so only the open sky is shaded
  scene.add(skyDome);

  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  scene.add(hemi, sun);

  let requestRender: () => void = () => {};
  let currentMood: MountainMood = initialMood;
  const sunDir = new THREE.Vector3();
  const applyLight = (l: Omit<MoodConfig, "label" | "swatch" | "sunAlt"> & { sunDir: [number, number, number] }) => {
    sky.uZenith.value.set(l.zenith);
    sky.uMid.value.set(l.mid);
    sky.uHorizon.value.set(l.horizon);
    sky.uMist.value.set(l.mist);
    sky.uHaze.value = span * l.haze;
    hemi.color.set(l.hemiSky);
    hemi.groundColor.set(l.hemiGround);
    hemi.intensity = l.hemiIntensity;
    sun.color.set(l.sunColor);
    sun.intensity = l.sunIntensity;
    sunDir.set(...l.sunDir).normalize();
    sun.position.copy(sunDir).multiplyScalar(span);
    built.surface.setSun(sunDir);
    renderer.toneMappingExposure = l.exposure;
    requestRender();
  };
  const setMood = (mood: MountainMood) => {
    currentMood = mood;
    const l = MOODS[mood];
    const alt = (l.sunAlt * Math.PI) / 180;
    const side = built.homeDirection.clone().normalize().rotateAround(new THREE.Vector2(), 0.4 - SUN_ASIDE);
    applyLight({ ...l, sunDir: [side.x * Math.cos(alt), Math.sin(alt), side.y * Math.cos(alt)] });
  };
  setMood(initialMood);

  /** Scrubs real winter sun direction, mountain shadows, and sky palette across local solar hours (e.g. 7..18). Pass null to return to preset mood. */
  const setSunHour = (hour: number | null) => {
    if (hour === null) setMood(currentMood);
    else applyLight({ ...solarLightAt(terrain.centerLat, hour), haze: 4.6 });
  };

  const camera = new THREE.PerspectiveCamera(38, 1, 5, span * 6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = 1.38;
  controls.minDistance = 40;
  controls.maxDistance = span * 2.2;

  const homeView = () => {
    // from the side the runs face, a little off-axis so the relief reads; upright screens look down more to fill their height
    const d = built.homeDirection.clone().rotateAround(new THREE.Vector2(), 0.4);
    const relief = (terrain.maxEle - terrain.minEle) * terrain.exaggeration;
    const tall = Math.max(0, 1 - camera.aspect);
    const back = span * (0.92 + tall * 0.2);
    camera.position.set(d.x * back, Math.max(span * (0.52 + tall * 0.55), relief * 0.55 + span * 0.35), d.y * back);
    controls.target.set(0, relief * 0.3, 0);
    controls.update();
    requestRender();
  };
  if (el.clientWidth > 0 && el.clientHeight > 0) camera.aspect = el.clientWidth / el.clientHeight;
  homeView();

  interface LabelItem {
    div: HTMLDivElement;
    obj: CSS2DObject;
    estW: number;
    estH: number;
  }
  const peakLabels = new THREE.Group();
  const isLandmark = (p: THREE.Vector3) =>
    built.landmarkViews.some((l) => l.kind === "peak" && Math.hypot(l.target.x - p.x, l.target.z - p.z) < 80);
  const rank = (p: (typeof built.peaks)[number]) => (isLandmark(p.position) ? 1e6 : 0) + (p.ele ?? 0);
  const peakItems: LabelItem[] = [];
  for (const p of [...built.peaks].sort((a, b) => rank(b) - rank(a))) {
    const div = document.createElement("div");
    div.className = "rounded-md border border-white/10 bg-[#090b10]/85 px-2 py-0.5 text-[11px] font-medium text-[#e8edf5] whitespace-nowrap";
    const text = p.ele ? `${p.name} · ${Math.round(p.ele * FT).toLocaleString()} ft` : p.name;
    div.textContent = text;
    const obj = new CSS2DObject(div);
    obj.position.copy(p.position).add(new THREE.Vector3(0, 60, 0));
    peakLabels.add(obj);
    peakItems.push({ div, obj, estW: Math.max(48, text.length * 6.5 + 18), estH: 22 });
  }
  scene.add(peakLabels);

  const lineLabels = new THREE.Group();
  const lineItems: (LabelItem & { at: THREE.Vector3 })[] = [];
  for (const l of built.lines) {
    const div = document.createElement("div");
    div.className = "rounded border border-white/5 bg-[#090b10]/75 px-1.5 py-px text-[10px] font-medium text-[#e8edf5] whitespace-nowrap";
    const sym = document.createElement("span");
    sym.className = "mr-1 text-[#8b95a8]";
    sym.textContent = DIFFICULTY[l.difficulty]?.symbol ?? "";
    div.append(sym, l.name);
    const obj = new CSS2DObject(div);
    obj.position.copy(l.labelAt);
    lineLabels.add(obj);
    obj.visible = false;
    lineItems.push({ div, at: l.labelAt, obj, estW: Math.max(44, (l.name.length + 2) * 6.0 + 14), estH: 18 });
  }
  scene.add(lineLabels);

  let viewW = 1;
  let viewH = 1;
  const resize = () => {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (w <= 0 || h <= 0) return;
    viewW = w;
    viewH = h;
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    for (const m of built.lineMaterials) m.resolution.set(w, h);
    requestRender();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();

  const hidden = (at: THREE.Vector3) => {
    const c = camera.position;
    for (let k = 1; k < 16; k++) {
      const f = k / 16;
      const x = c.x + (at.x - c.x) * f;
      const z = c.z + (at.z - c.z) * f;
      if (built.terrain.yAt(x, z) > c.y + (at.y - c.y) * f + 8) return true;
    }
    return false;
  };

  const isContinuous = opts.continuous !== false;
  const proj = new THREE.Vector3();
  let declutterTick = 0;
  // Pure-math screen-space label overlap check: zero getBoundingClientRect() DOM reflows inside rAF.
  const declutter = (force = false) => {
    const stride = isContinuous ? 8 : 4;
    if (!force && ++declutterTick % stride) return;
    const kept: { left: number; right: number; top: number; bottom: number }[] = [];
    const placeItem = (item: LabelItem) => {
      proj.copy(item.obj.position).project(camera);
      let show = false;
      if (proj.z >= -1 && proj.z <= 1) {
        const sx = (proj.x * 0.5 + 0.5) * viewW;
        const sy = (-proj.y * 0.5 + 0.5) * viewH;
        const left = sx - item.estW * 0.5;
        const right = sx + item.estW * 0.5;
        const top = sy - item.estH * 0.5;
        const bottom = sy + item.estH * 0.5;
        if (right >= 0 && left <= viewW && bottom >= 0 && top <= viewH) {
          const hit = kept.some((k) => left < k.right + 4 && right > k.left - 4 && top < k.bottom + 2 && bottom > k.top - 2);
          if (!hit) {
            kept.push({ left, right, top, bottom });
            show = true;
          }
        }
      }
      if (item.obj.visible !== show) item.obj.visible = show; // hidden labels leave the page's layout altogether
    };
    if (peakLabels.visible) for (const item of peakItems) placeItem(item);
    if (lineLabels.visible)
      for (const l of lineItems) {
        const show = camera.position.distanceToSquared(l.at) < LINE_LABEL_DIST_SQ && !hidden(l.at);
        if (show) placeItem(l);
        else if (l.obj.visible) l.obj.visible = false;
      }
  };

  const frameCallbacks: ((dt: number) => void)[] = [];
  const afterRenderCallbacks: (() => void)[] = [];
  const prevCamPos = new THREE.Vector3();
  const prevTarget = new THREE.Vector3();
  let lastFrameAt = 0;
  let spunMs = 0;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const setRatio = (r: number) => {
    if (Math.abs(renderer.getPixelRatio() - r) > 0.01) renderer.setPixelRatio(r);
  };

  const scheduler = createFrameScheduler({
    schedule: (cb) => requestAnimationFrame(cb),
    cancel: (id) => cancelAnimationFrame(id),
    now: () => performance.now(),
    isHidden: () => document.hidden,
    continuous: isContinuous,
    tick: (dt) => {
      const at = performance.now();
      if (resolution.frame(at - lastFrameAt)) setRatio(resolution.ratio);
      else if (!isContinuous) setRatio(resolution.ratio); // back from the sharp resting frame
      lastFrameAt = at;
      if (controls.autoRotate && !isContinuous) {
        spunMs += dt * 1000;
        if (reducedMotion || spunMs > SPIN_MS) {
          controls.autoRotate = false;
          spunMs = 0;
          opts.onSpinEnd?.();
        }
      }
      for (const cb of frameCallbacks) cb(dt);
      prevCamPos.copy(camera.position);
      prevTarget.copy(controls.target);
      controls.update();
      // the glide after a flick is over once a frame moves less than a fraction of a pixel
      const still = (camera.position.distanceTo(controls.target) * 1.5e-4) ** 2;
      const cameraMoved = prevCamPos.distanceToSquared(camera.position) > still || prevTarget.distanceToSquared(controls.target) > still;
      built.updateDetail(camera.position);
      renderer.render(scene, camera);
      for (const cb of afterRenderCallbacks) cb();
      labelRenderer.render(scene, camera);
      declutter(false);
      return controls.autoRotate || cameraMoved;
    },
    onSettled: () => {
      declutter(true);
      if (renderer.getPixelRatio() < fullRatio) {
        // the view has stopped moving: one sharp frame to rest on
        setRatio(fullRatio);
        renderer.render(scene, camera);
      }
      labelRenderer.render(scene, camera);
    },
  });
  requestRender = scheduler.requestRender;

  const onControlStart = () => scheduler.setInteracting(true);
  const onControlEnd = () => scheduler.setInteracting(false);
  const onContextLost = (e: Event) => {
    e.preventDefault();
    scheduler.setPaused(true);
    opts.onContextLost?.();
  };
  const onContextRestored = () => {
    scheduler.setPaused(false);
    scheduler.requestRender();
    opts.onContextRestored?.();
  };

  controls.addEventListener("start", onControlStart);
  controls.addEventListener("end", onControlEnd);
  controls.addEventListener("change", requestRender);
  document.addEventListener("visibilitychange", scheduler.onVisibilityChange);
  renderer.domElement.addEventListener("webglcontextlost", onContextLost);
  renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);
  requestRender();

  return {
    span,
    renderer,
    scene,
    camera,
    controls,
    peakLabels,
    lineLabels,
    homeView,
    setMood,
    setSunHour,
    requestRender,
    onFrame: (cb: (dt: number) => void) => frameCallbacks.push(cb),
    afterRender: (cb: () => void) => afterRenderCallbacks.push(cb),
    dispose: () => {
      scheduler.dispose();
      controls.removeEventListener("start", onControlStart);
      controls.removeEventListener("end", onControlEnd);
      controls.removeEventListener("change", requestRender);
      document.removeEventListener("visibilitychange", scheduler.onVisibilityChange);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      renderer.domElement.removeEventListener("touchstart", onEdgeTouch);
      ro.disconnect();
      controls.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      built.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // hand the GPU memory back now; browsers otherwise hold several old maps' worth
      el.replaceChildren();
    },
  };
}
