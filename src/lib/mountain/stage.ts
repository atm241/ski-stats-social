import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { DIFFICULTY, type MountainScene } from "./buildScene";
import { solarLightAt } from "./solar";

const FT = 3.28084;
/** Line names show once the camera is this close (m): zoomed in on an area, not the whole-resort view. */
const LINE_LABEL_DIST = 2600;

export type MountainMood = "bluebird" | "alpenglow" | "golden" | "storm";

interface MoodConfig {
  label: string;
  swatch: string;
  zenith: string;
  mid: string;
  horizon: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  sunDir: [number, number, number];
  exposure: number;
}

export const MOODS: Record<MountainMood, MoodConfig> = {
  bluebird: {
    label: "Bluebird",
    swatch: "#4f94d4",
    zenith: "#3570ba",
    mid: "#8bc2eb",
    horizon: "#ebf2fa",
    fog: "#dce8f5",
    fogNear: 0.78,
    fogFar: 2.75,
    hemiSky: "#84b8f0",
    hemiGround: "#4b6491",
    hemiIntensity: 0.95,
    sunColor: "#fff0d4",
    sunIntensity: 2.65,
    sunDir: [-0.62, 0.58, 0.52],
    exposure: 1.06,
  },
  alpenglow: {
    label: "Alpenglow",
    swatch: "#f28c7d",
    zenith: "#222c54",
    mid: "#8c6496",
    horizon: "#f5b694",
    fog: "#ceb2c6",
    fogNear: 0.72,
    fogFar: 2.55,
    hemiSky: "#b290d4",
    hemiGround: "#3d3969",
    hemiIntensity: 0.92,
    sunColor: "#ff9b6b",
    sunIntensity: 2.85,
    sunDir: [-0.78, 0.34, 0.52],
    exposure: 1.04,
  },
  golden: {
    label: "Golden Hour",
    swatch: "#f5b864",
    zenith: "#2c5fa1",
    mid: "#99bdd9",
    horizon: "#fae0b6",
    fog: "#eadbc4",
    fogNear: 0.75,
    fogFar: 2.65,
    hemiSky: "#8eb4de",
    hemiGround: "#516385",
    hemiIntensity: 0.92,
    sunColor: "#ffc273",
    sunIntensity: 2.8,
    sunDir: [-0.74, 0.42, 0.52],
    exposure: 1.05,
  },
  storm: {
    label: "Powder Storm",
    swatch: "#8ca2ba",
    zenith: "#5a6e87",
    mid: "#9ab0c4",
    horizon: "#d2dce6",
    fog: "#c6d3e1",
    fogNear: 0.52,
    fogFar: 2.0,
    hemiSky: "#c4d5e8",
    hemiGround: "#6b7f99",
    hemiIntensity: 1.38,
    sunColor: "#e8f0f9",
    sunIntensity: 1.25,
    sunDir: [-0.45, 0.8, 0.38],
    exposure: 1.02,
  },
};

export const MOOD_LIST: MountainMood[] = ["bluebird", "alpenglow", "golden", "storm"];

export interface StageOptions {
  /** Cap DPR at 1.5 and shadow map at 1024×1024 for smooth mobile GPU performance. */
  mobile?: boolean;
  mood?: MountainMood;
}

/** Heuristic for mobile browsers and Expo WKWebView where large shadow maps stall frame rates. */
export function isMobileGpu(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth < 768 || navigator.maxTouchPoints > 1 || "ReactNativeWebView" in window;
}

/**
 * Renderer, procedural Niehues gradient sky dome, static baked shadows, 4 lighting moods,
 * orbit controls, peak/line labels, and the render loop around a built mountain.
 */
export function createStage(el: HTMLElement, built: MountainScene, opts: StageOptions = {}) {
  const { terrain } = built;
  const span = Math.max(terrain.widthM, terrain.depthM);
  const initialMood = opts.mood ?? "bluebird";
  const cfg0 = MOODS[initialMood];

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, opts.mobile ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = opts.mobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  // Static shadow bake: mountain terrain, trees, cliffs & lifts don't move, so baking once cuts iOS GPU load 2–4x!
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = cfg0.exposure;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "none";
  el.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.inset = "0";
  labelRenderer.domElement.style.pointerEvents = "none";
  labelRenderer.domElement.style.isolation = "isolate"; // keep its per-label z-indexes under the overlay panels
  el.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(cfg0.horizon);
  const fog = new THREE.Fog(cfg0.fog, span * cfg0.fogNear, span * cfg0.fogFar);
  scene.fog = fog;
  scene.add(built.root);

  // Procedural vertical gradient sky dome (Niehues cobalt zenith -> alpine mid -> warm horizon)
  const skyGeo = new THREE.SphereGeometry(span * 4.5, 16, 12);
  const skyUniforms = {
    uZenith: { value: new THREE.Color(cfg0.zenith) },
    uMid: { value: new THREE.Color(cfg0.mid) },
    uHorizon: { value: new THREE.Color(cfg0.horizon) },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = h < 0.28
          ? mix(uHorizon, uMid, smoothstep(0.0, 0.28, h))
          : mix(uMid, uZenith, smoothstep(0.28, 0.85, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -1;
  scene.add(skyDome);

  const hemi = new THREE.HemisphereLight(cfg0.hemiSky, cfg0.hemiGround, cfg0.hemiIntensity);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(cfg0.sunColor, cfg0.sunIntensity);
  sun.position.set(...cfg0.sunDir).normalize().multiplyScalar(span);
  sun.castShadow = true;
  const shadowRes = opts.mobile ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowRes, shadowRes);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -span * 0.6;
  sc.right = sc.top = span * 0.6;
  sc.near = 10;
  sc.far = span * 3;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  let currentMood: MountainMood = initialMood;
  const setMood = (mood: MountainMood) => {
    currentMood = mood;
    const cfg = MOODS[mood];
    skyUniforms.uZenith.value.set(cfg.zenith);
    skyUniforms.uMid.value.set(cfg.mid);
    skyUniforms.uHorizon.value.set(cfg.horizon);
    scene.background = new THREE.Color(cfg.horizon);
    fog.color.set(cfg.fog);
    fog.near = span * cfg.fogNear;
    fog.far = span * cfg.fogFar;
    hemi.color.set(cfg.hemiSky);
    hemi.groundColor.set(cfg.hemiGround);
    hemi.intensity = cfg.hemiIntensity;
    sun.color.set(cfg.sunColor);
    sun.intensity = cfg.sunIntensity;
    sun.position.set(...cfg.sunDir).normalize().multiplyScalar(span);
    renderer.toneMappingExposure = cfg.exposure;
    renderer.shadowMap.needsUpdate = true;
  };

  /** Scrubs real winter sun direction, mountain shadows, and sky palette across local solar hours (e.g. 7..18). Pass null to return to preset mood. */
  const setSunHour = (hour: number | null) => {
    if (hour === null) {
      setMood(currentMood);
      return;
    }
    const s = solarLightAt(terrain.centerLat, hour);
    skyUniforms.uZenith.value.set(s.zenith);
    skyUniforms.uMid.value.set(s.mid);
    skyUniforms.uHorizon.value.set(s.horizon);
    scene.background = new THREE.Color(s.horizon);
    fog.color.set(s.fog);
    fog.near = span * 0.8;
    fog.far = span * 2.85;
    hemi.color.set(s.hemiSky);
    hemi.groundColor.set(s.hemiGround);
    hemi.intensity = s.hemiIntensity;
    sun.color.set(s.sunColor);
    sun.intensity = s.sunIntensity;
    sun.position.set(...s.sunDir).normalize().multiplyScalar(span);
    renderer.toneMappingExposure = s.exposure;
    renderer.shadowMap.needsUpdate = true;
  };

  const camera = new THREE.PerspectiveCamera(38, 1, 5, span * 6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = 1.38;
  controls.minDistance = 40;
  controls.maxDistance = span * 2.2;

  const homeView = () => {
    // from the side the runs face, a little off-axis so the relief reads
    const d = built.homeDirection.clone().rotateAround(new THREE.Vector2(), 0.4);
    camera.position.set(d.x * span * 1.41, span * 0.75, d.y * span * 1.41);
    controls.target.set(0, (terrain.maxEle - terrain.minEle) * terrain.exaggeration * 0.35, 0);
    controls.update();
  };
  homeView();

  const peakLabels = new THREE.Group();
  const isLandmark = (p: THREE.Vector3) =>
    built.landmarkViews.some((l) => l.kind === "peak" && Math.hypot(l.target.x - p.x, l.target.z - p.z) < 80);
  const rank = (p: (typeof built.peaks)[number]) => (isLandmark(p.position) ? 1e6 : 0) + (p.ele ?? 0);
  const labelDivs: HTMLDivElement[] = [];
  for (const p of [...built.peaks].sort((a, b) => rank(b) - rank(a))) {
    const div = document.createElement("div");
    div.className = "rounded-md border border-white/10 bg-[#090b10]/85 px-2 py-0.5 text-[11px] font-medium text-[#e8edf5] whitespace-nowrap transition-opacity duration-200";
    labelDivs.push(div);
    div.textContent = p.ele ? `${p.name} · ${Math.round(p.ele * FT).toLocaleString()} ft` : p.name;
    const obj = new CSS2DObject(div);
    obj.position.copy(p.position).add(new THREE.Vector3(0, 60, 0));
    peakLabels.add(obj);
  }
  scene.add(peakLabels);

  const lineLabels = new THREE.Group();
  const lineDivs: { div: HTMLDivElement; at: THREE.Vector3; obj: CSS2DObject }[] = [];
  for (const l of built.lines) {
    const div = document.createElement("div");
    div.className = "rounded border border-white/5 bg-[#090b10]/75 px-1.5 py-px text-[10px] font-medium text-[#e8edf5] whitespace-nowrap transition-opacity duration-200";
    const sym = document.createElement("span");
    sym.className = "mr-1 text-[#8b95a8]";
    sym.textContent = DIFFICULTY[l.difficulty]?.symbol ?? "";
    div.append(sym, l.name);
    div.style.opacity = "0";
    const obj = new CSS2DObject(div);
    obj.position.copy(l.labelAt);
    lineLabels.add(obj);
    obj.visible = false;
    lineDivs.push({ div, at: l.labelAt, obj });
  }
  scene.add(lineLabels);

  const resize = () => {
    const w = el.clientWidth;
    const h = el.clientHeight;
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    for (const m of built.lineMaterials) m.resolution.set(w, h);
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

  let declutterTick = 0;
  const declutter = () => {
    if (++declutterTick % 8) return;
    const candidates: HTMLDivElement[] = [];
    if (peakLabels.visible) for (const div of labelDivs) if (div.style.display !== "none") candidates.push(div);
    if (lineLabels.visible)
      for (const l of lineDivs) {
        const show = camera.position.distanceTo(l.at) < LINE_LABEL_DIST && !hidden(l.at);
        if (l.obj.visible !== show) l.obj.visible = show;
        if (show && l.div.style.display !== "none") candidates.push(l.div);
      }
    const rects = candidates.map((d) => d.getBoundingClientRect());
    const kept: DOMRect[] = [];
    const shown = rects.map((r) => {
      const hit = kept.some((k) => r.left < k.right + 4 && r.right > k.left - 4 && r.top < k.bottom + 2 && r.bottom > k.top - 2);
      if (!hit) kept.push(r);
      return !hit;
    });
    candidates.forEach((d, k) => {
      const o = shown[k] ? "1" : "0";
      if (d.style.opacity !== o) d.style.opacity = o;
    });
  };

  const frameCallbacks: ((dt: number) => void)[] = [];
  const afterRenderCallbacks: (() => void)[] = [];
  let frame = 0;
  let last = performance.now();
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const cb of frameCallbacks) cb(dt);
    controls.update();
    renderer.render(scene, camera);
    for (const cb of afterRenderCallbacks) cb();
    labelRenderer.render(scene, camera);
    declutter();
  };
  frame = requestAnimationFrame(loop);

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
    onFrame: (cb: (dt: number) => void) => frameCallbacks.push(cb),
    afterRender: (cb: () => void) => afterRenderCallbacks.push(cb),
    dispose: () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      controls.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      built.dispose();
      renderer.dispose();
      el.replaceChildren();
    },
  };
}
