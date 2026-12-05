"use client";

import { Check, Palette, RotateCcw, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createSkier } from "@/lib/mountain/skier";
import { DEFAULT_SKIER_KIT, KIT_PRESETS, normalizeHex, parseSkierKit, type SkierKit } from "@/lib/skierKit";

type ColorField = {
  key: keyof Pick<SkierKit, "jacket" | "pants" | "headgearColor" | "goggles" | "boardTop" | "boardBase" | "packColor" | "poleColor">;
  label: string;
  hideWhen?: (k: SkierKit) => boolean;
};

const COLOR_FIELDS: ColorField[] = [
  { key: "jacket", label: "Jacket" },
  { key: "pants", label: "Pants / Bibs" },
  { key: "headgearColor", label: "Helmet / Beanie" },
  { key: "goggles", label: "Goggles lens" },
  { key: "boardTop", label: "Skis / Board top" },
  { key: "boardBase", label: "Base color (airs)" },
  { key: "packColor", label: "Backpack", hideWhen: (k) => !k.hasPack },
  { key: "poleColor", label: "Ski poles", hideWhen: (k) => k.style === "snowboard" },
];

type PreviewPose = "idle" | "carve" | "grab";

/** Live rotatable 3D ski/snowboard character customizer with exact hex color pickers. */
export function CharacterDesigner({ initialKit, compact = false }: { initialKit: SkierKit; compact?: boolean }) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const [kit, setKit] = useState<SkierKit>(initialKit);
  const [poseMode, setPoseMode] = useState<PreviewPose>("carve");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const poseRef = useRef<PreviewPose>(poseMode);
  useEffect(() => {
    poseRef.current = poseMode;
  }, [poseMode]);

  // Mount Three.js 3D turntable once, rebuild rider mesh live whenever `kit` changes
  const sceneRef = useRef<{
    riderPivot: THREE.Group;
    rider: ReturnType<typeof createSkier> | null;
  } | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const SLOPE_PITCH = 0.36; // ~21° downhill fall-line pitch for Carve mode

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(3.05, 1.8, 4.05);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.35;
    controls.minDistance = 2.2;
    controls.maxDistance = 6.2;
    controls.target.set(0, 0.68, 0);
    controls.update();

    // Crisp alpine studio lighting
    scene.add(new THREE.HemisphereLight("#bfe0ff", "#4c638c", 1.1));
    const key = new THREE.DirectionalLight("#fff5e6", 2.4);
    key.position.set(3.5, 5, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight("#7dd3fc", 1.1);
    rim.position.set(-4, 3, -3.5);
    scene.add(rim);

    // 1) Flat snow diorama turntable plinth (used for Air / Base and Stand modes)
    const flatPlinthGroup = new THREE.Group();
    const plinthGeo = new THREE.CylinderGeometry(1.18, 1.32, 0.24, 16);
    const plinthMat = new THREE.MeshLambertMaterial({ color: "#eaf2fb", flatShading: true });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.12;
    flatPlinthGroup.add(plinth);

    const earthGeo = new THREE.CylinderGeometry(1.32, 1.24, 0.22, 16);
    const earthMat = new THREE.MeshLambertMaterial({ color: "#3b475c", flatShading: true });
    const earth = new THREE.Mesh(earthGeo, earthMat);
    earth.position.y = -0.35;
    flatPlinthGroup.add(earth);
    scene.add(flatPlinthGroup);

    // 2) Pitched alpine slope diorama slice (used for Carve mode so turns happen on a real slope!)
    const slopeGroup = new THREE.Group();
    const slopeTilt = new THREE.Group();
    slopeTilt.rotation.x = SLOPE_PITCH;
    slopeGroup.add(slopeTilt);

    const slopeSnowGeo = new THREE.BoxGeometry(2.45, 0.22, 3.1, 8, 1, 10);
    // Subtle low-poly snowpack sculpting along the outer berms (keep center track smooth)
    const sPos = slopeSnowGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const vx = sPos.getX(i);
      const vy = sPos.getY(i);
      const vz = sPos.getZ(i);
      if (vy > 0 && Math.abs(vx) > 0.65) {
        sPos.setY(i, vy + (Math.abs(vx) - 0.65) * 0.14 + Math.sin(vz * 2.4 + vx * 3.1) * 0.03);
      }
    }
    slopeSnowGeo.computeVertexNormals();
    const slopeSnow = new THREE.Mesh(slopeSnowGeo, plinthMat);
    slopeSnow.position.y = -0.11;
    slopeTilt.add(slopeSnow);

    const slopeEarthGeo = new THREE.BoxGeometry(2.48, 0.34, 3.14);
    const slopeEarth = new THREE.Mesh(slopeEarthGeo, earthMat);
    slopeEarth.position.y = -0.39;
    slopeTilt.add(slopeEarth);

    // Subtle ice-blue carved S-track marks trailing uphill (-Z) behind the rider
    const trackMat = new THREE.MeshBasicMaterial({ color: "#7db8f0", transparent: true, opacity: 0.45 });
    const trackPtsA: THREE.Vector3[] = [];
    const trackPtsB: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      const z = -1.42 + u * 1.48;
      const sway = Math.sin(u * Math.PI * 2.1) * 0.22;
      trackPtsA.push(new THREE.Vector3(sway - 0.11, 0.012, z));
      trackPtsB.push(new THREE.Vector3(sway + 0.11, 0.012, z));
    }
    const trackGeoA = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trackPtsA), 20, 0.022, 4, false);
    const trackGeoB = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trackPtsB), 20, 0.022, 4, false);
    slopeTilt.add(new THREE.Mesh(trackGeoA, trackMat), new THREE.Mesh(trackGeoB, trackMat));

    // Instanced snow spray puffs kicked off the downhill edge during slope carves
    const SPRAY_N = 18;
    const sprayGeo = new THREE.IcosahedronGeometry(0.055, 0);
    const sprayMat = new THREE.MeshLambertMaterial({ color: "#ffffff", flatShading: true });
    const sprayMesh = new THREE.InstancedMesh(sprayGeo, sprayMat, SPRAY_N);
    sprayMesh.frustumCulled = false;
    slopeTilt.add(sprayMesh);
    const puffs = Array.from({ length: SPRAY_N }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0.5 }));
    let puffHead = 0;
    let puffAcc = 0;
    const m4 = new THREE.Matrix4();
    const pv = new THREE.Vector3();
    const sv = new THREE.Vector3();
    const pq = new THREE.Quaternion();
    const zeroV = new THREE.Vector3(0, 0, 0);
    for (let k = 0; k < SPRAY_N; k++) {
      m4.compose(pv, pq, zeroV);
      sprayMesh.setMatrixAt(k, m4);
    }
    sprayMesh.instanceMatrix.needsUpdate = true;

    scene.add(slopeGroup);

    // Rider pivot tilts smoothly onto the slope in Carve mode and stays level in Air/Stand modes
    const riderPivot = new THREE.Group();
    scene.add(riderPivot);

    sceneRef.current = { riderPivot, rider: null };

    const resize = () => {
      const w = el.clientWidth || 300;
      const h = el.clientHeight || 300;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const mode = poseRef.current;
      const onSlope = mode === "carve";
      slopeGroup.visible = onSlope;
      flatPlinthGroup.visible = !onSlope;
      riderPivot.rotation.x = onSlope ? SLOPE_PITCH : 0;

      const r = sceneRef.current?.rider;
      if (r) {
        if (mode === "carve") {
          r.pose("run", dt * 0.9, null);
          const roll = r.carveRoll();
          const rx = -roll * 0.72;
          r.object.position.set(rx, 0.025, 0);
          r.object.rotation.y = -roll * 0.55;
          r.setGroundY(0.01, true);

          // Emit crisp powder spray puffs off the carving edge
          if (Math.abs(roll) > 0.1) {
            puffAcc += dt * 22;
            while (puffAcc >= 1) {
              puffAcc -= 1;
              const p = puffs[puffHead++ % SPRAY_N];
              const side = roll >= 0 ? -1 : 1;
              p.x = rx + side * 0.14 + (Math.random() - 0.5) * 0.1;
              p.y = 0.08;
              p.z = -0.35 + (Math.random() - 0.5) * 0.18;
              p.vx = side * (0.45 + Math.random() * 0.55);
              p.vy = 0.55 + Math.random() * 0.45;
              p.vz = -1.35 - Math.random() * 0.6;
              p.age = 0;
              p.life = 0.42 + Math.random() * 0.2;
            }
          }
          let dirty = false;
          for (let k = 0; k < SPRAY_N; k++) {
            const p = puffs[k];
            if (p.age >= p.life) continue;
            dirty = true;
            p.age += dt;
            if (p.age >= p.life) {
              m4.compose(pv.set(p.x, p.y, p.z), pq, zeroV);
              sprayMesh.setMatrixAt(k, m4);
              continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            p.vy -= 1.6 * dt;
            const u = p.age / p.life;
            const s = Math.sin(u * Math.PI) * (0.65 + u * 0.85);
            m4.compose(pv.set(p.x, p.y, p.z), pq, sv.setScalar(s));
            sprayMesh.setMatrixAt(k, m4);
          }
          if (dirty) sprayMesh.instanceMatrix.needsUpdate = true;
        } else if (mode === "grab") {
          r.object.position.set(0, 0.28 + Math.sin(now / 420) * 0.08, 0);
          r.object.rotation.y = 0;
          r.pose("run", dt, {
            trick: { label: "Grab", spinDeg: 0, source: "simulated" },
            feature: "kicker",
            park: null,
            position: { x: 0, y: 0, z: 0 },
            heading: 0,
            bodyYaw: Math.sin(now / 900) * 0.35,
            roll: 0,
            pose: "air",
            grab: 0.85,
            spread: 0,
          });
          r.setGroundY(0, true);
        } else {
          r.object.position.set(0, 0, 0);
          r.object.rotation.y = 0;
          r.pose("idle", dt, null);
          r.setGroundY(0, true);
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      sceneRef.current?.rider?.dispose();
      sceneRef.current = null;
      plinthGeo.dispose();
      plinthMat.dispose();
      earthGeo.dispose();
      earthMat.dispose();
      slopeSnowGeo.dispose();
      slopeEarthGeo.dispose();
      trackGeoA.dispose();
      trackGeoB.dispose();
      trackMat.dispose();
      sprayGeo.dispose();
      sprayMat.dispose();
      sprayMesh.dispose();
      renderer.dispose();
      el.replaceChildren();
    };
  }, []);

  // Swap 3D rider mesh instantly on any kit change
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    if (ctx.rider) {
      ctx.riderPivot.remove(ctx.rider.object);
      ctx.rider.dispose();
    }
    const next = createSkier(kit, 1);
    ctx.riderPivot.add(next.object);
    ctx.rider = next;
  }, [kit]);

  function setField<K extends keyof SkierKit>(key: K, value: SkierKit[K]) {
    setSaved(false);
    setKit((prev) => ({ ...prev, [key]: value }));
  }

  async function onSave() {
    setSaving(true);
    setError(null);
    setSaved(false);
    const clean = parseSkierKit(kit);
    setKit(clean);
    const res = await fetch("/api/me/kit", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clean),
    });
    setSaving(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Couldn't save your fit.");
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="card overflow-hidden">
      <div className={`grid ${compact ? "lg:grid-cols-[300px_1fr]" : "lg:grid-cols-[380px_1fr]"}`}>
        {/* 3D Live Preview Stage */}
        <div className="relative flex flex-col justify-between border-b border-line bg-gradient-to-b from-[#1a3a6d] via-[#274c7d] to-[#111722] lg:border-r lg:border-b-0">
          <div ref={host} className={compact ? "h-[320px] w-full" : "h-[400px] w-full lg:h-full lg:min-h-[440px]"} />
          <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-white/10 bg-bg/70 px-2.5 py-1 text-[11px] font-medium text-ink-soft backdrop-blur">
            Drag to spin 360°
          </div>
          <div className="absolute right-3 bottom-3 left-3 flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-white/10 bg-bg/75 p-0.5 text-xs backdrop-blur">
              {(
                [
                  { id: "carve", label: "Carve" },
                  { id: "grab", label: "Air / Base" },
                  { id: "idle", label: "Stand" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPoseMode(p.id)}
                  className={`rounded-md px-2.5 py-1 transition-colors ${poseMode === p.id ? "bg-white/15 text-ink" : "text-ink-soft hover:text-ink"}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setSaved(false);
                setKit(DEFAULT_SKIER_KIT);
              }}
              title="Reset to default"
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-bg/75 px-2.5 py-1 text-xs text-ink-soft backdrop-blur hover:text-ink"
            >
              <RotateCcw size={12} aria-hidden /> Reset
            </button>
          </div>
        </div>

        {/* Exact Fit & Hex Controls */}
        <div className="space-y-5 p-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="label flex items-center gap-1.5">
                <Sparkles size={12} className="text-accent" aria-hidden /> Quick fit presets
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {KIT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSaved(false);
                    setKit(p.kit);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.kit.jacket }} />
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.kit.pants }} />
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Style toggles: Skis vs Snowboard, Stance, Helmet vs Beanie, Backpack */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <div className="text-xs text-ink-soft">Ride style</div>
              <div className="grid grid-cols-2 rounded-lg border border-line bg-raised p-0.5 text-xs">
                {(["ski", "snowboard"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setField("style", st)}
                    className={`rounded-md py-1.5 font-medium capitalize ${kit.style === st ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
                  >
                    {st === "ski" ? "Skis" : "Board"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-xs text-ink-soft">Headgear</div>
              <div className="grid grid-cols-2 rounded-lg border border-line bg-raised p-0.5 text-xs">
                {(["helmet", "beanie"] as const).map((hg) => (
                  <button
                    key={hg}
                    type="button"
                    onClick={() => setField("headgear", hg)}
                    className={`rounded-md py-1.5 font-medium capitalize ${kit.headgear === hg ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
                  >
                    {hg}
                  </button>
                ))}
              </div>
            </div>

            {kit.style === "snowboard" ? (
              <div className="space-y-1">
                <div className="text-xs text-ink-soft">Stance</div>
                <div className="grid grid-cols-2 rounded-lg border border-line bg-raised p-0.5 text-xs">
                  {(["regular", "goofy"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setField("stance", s)}
                      className={`rounded-md py-1.5 font-medium capitalize ${kit.stance === s ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="text-xs text-ink-soft">Freeride pack</div>
                <button
                  type="button"
                  onClick={() => setField("hasPack", !kit.hasPack)}
                  className={`w-full rounded-lg border px-3 py-1.5 text-xs font-medium ${kit.hasPack ? "border-accent/50 bg-accent/10 text-accent" : "border-line bg-raised text-ink-soft"}`}
                >
                  {kit.hasPack ? "Pack equipped" : "No pack"}
                </button>
              </div>
            )}
          </div>

          {kit.style === "snowboard" && (
            <label className="inline-flex items-center gap-2 text-xs text-ink-soft">
              <input type="checkbox" checked={kit.hasPack} onChange={(e) => setField("hasPack", e.target.checked)} />
              Wear freeride backpack
            </label>
          )}

          {/* Exact Hex Color Pickers */}
          <div className="space-y-2">
            <div className="label flex items-center gap-1.5">
              <Palette size={12} className="text-accent" aria-hidden /> Exact hex colors
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {COLOR_FIELDS.filter((f) => !f.hideWhen?.(kit)).map((f) => (
                <div key={f.key} className="card-raised flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-xs font-medium text-ink-soft">{f.label}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={normalizeHex(kit[f.key], DEFAULT_SKIER_KIT[f.key])}
                      onChange={(e) => setField(f.key, e.target.value)}
                      aria-label={`${f.label} color picker`}
                      className="h-6 w-7 cursor-pointer rounded border border-line bg-transparent p-0"
                    />
                    <input
                      type="text"
                      value={kit[f.key]}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (/^#?[0-9a-f]{0,6}$/i.test(raw)) {
                          setSaved(false);
                          setKit((prev) => ({ ...prev, [f.key]: raw.startsWith("#") ? raw : `#${raw}` }));
                        }
                      }}
                      onBlur={(e) => setField(f.key, normalizeHex(e.target.value, DEFAULT_SKIER_KIT[f.key]))}
                      maxLength={7}
                      aria-label={`${f.label} hex code`}
                      className="num w-[74px] rounded-md border border-line bg-bg px-2 py-1 text-xs uppercase text-ink"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {error && <p className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-xs text-ink-faint">Your custom 3D fit appears in every solo replay, crew replay, ghost race, and shared link.</p>
            <button type="button" onClick={onSave} disabled={saving} className="btn-primary">
              {saved ? <Check size={14} aria-hidden /> : null}
              {saving ? "Saving fit…" : saved ? "Fit saved!" : "Save my 3D fit"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
