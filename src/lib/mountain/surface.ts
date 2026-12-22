import * as THREE from "three";
import type { cliffIndex } from "./cliffs";
import { castShadows, computeRelief } from "./relief";
import { rng, type TreeKind } from "./props";
import { mountainReliefUrl } from "./source";
import type { Terrain } from "./terrain";
import type { MountainData } from "./types";

/*
 * How the mountain is lit and coloured. The look comes from per-pixel images rather than geometry:
 *   relief  ground normals + open sky, baked at ~9 m (scripts/build-relief.ts)
 *   cover   what's on the ground: rock, evergreens, bare trees, cut runs
 *   shadow  where ridges block the sun, worked out again whenever the sun moves
 * Every material on the mountain (snow, trees, lifts, trails) goes through the same light and haze,
 * so things far away and things at the tile's edge fade into the sky together.
 */

/** Uniform objects shared by reference across every mountain material: set once, seen everywhere. */
export interface AlpineUniforms {
  uRelief: { value: THREE.Texture };
  uCover: { value: THREE.Texture };
  uShadow: { value: THREE.Texture };
  uNoise: { value: THREE.Texture };
  uSize: { value: THREE.Vector2 };
  uSun: { value: THREE.Vector3 };
  uZenith: { value: THREE.Color };
  uMid: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  /** what the valleys around the mountain dissolve into, below the horizon */
  uMist: { value: THREE.Color };
  /** distance (m) at which haze has taken over about two thirds of the colour */
  uHaze: { value: number };
  uExag: { value: number };
  uLayerMode: { value: number };
  uContourStep: { value: number };
}

const UNIFORMS_GLSL = /* glsl */ `
uniform sampler2D uRelief;
uniform sampler2D uCover;
uniform sampler2D uShadow;
uniform sampler2D uNoise;
uniform vec2 uSize;
uniform vec3 uSun;
uniform float uHaze;
uniform float uExag;
`;

/** Sky colour in a direction; the dome and the haze both use it, so they always match. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uMist;
vec3 alpineSky(vec3 dir) {
  float h = dir.y;
  vec3 col = h < 0.22 ? mix(uHorizon, uMid, smoothstep(0.0, 0.22, h)) : mix(uMid, uZenith, smoothstep(0.22, 0.9, h));
  return mix(col, uMist, smoothstep(0.0, 0.45, -h));
}
`;

const HAZE_GLSL = /* glsl */ `
{
  vec3 toFrag = vAlpine - cameraPosition;
  float dist = length(toFrag);
  #ifdef ALPINE_GROUND
    float underside = gl_FrontFacing ? 0.0 : 1.0; // seen from below or behind, the ground is just more mist
  #else
    float underside = 0.0;
  #endif
  float haze = 1.0 - exp(-pow(dist / uHaze, 1.5));
  // the tile's border dissolves into mist instead of ending in a cut
  vec2 rim = uSize * 0.5 - abs(vAlpine.xz);
  float wisp = texture2D(uNoise, vAlpine.xz / 2600.0).r;
  float border = 1.0 - smoothstep(0.0, 1.0, (min(rim.x, rim.y) / (min(uSize.x, uSize.y) * 0.13)) * (0.65 + 0.7 * wisp));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, alpineSky(toFrag / dist), max(haze, max(border, underside)));
}
#include <tonemapping_fragment>`;

const POSITION_GLSL = /* glsl */ `
  vec4 alpineWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    alpineWorld = instanceMatrix * alpineWorld;
  #endif
  vAlpine = (modelMatrix * alpineWorld).xyz;`;

/** Ridge shadows, per-tree tint and haze for anything standing on the mountain (trees, rocks, lifts, trails). */
export function alpine<T extends THREE.Material>(mat: T, u: AlpineUniforms, opts: { vary?: boolean; ribbon?: boolean } = {}): T {
  mat.customProgramCacheKey = () => `gapr-alpine-${opts.vary ? 1 : 0}${opts.ribbon ? 1 : 0}`;
  (mat as unknown as { fog: boolean }).fog = false;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D uShadow;\nuniform vec2 uSize;\nvarying vec3 vAlpine;\nvarying float vSunlit;${opts.ribbon ? "\nattribute float side;\nvarying float vSide;" : ""}`)
      .replace(
        "#include <project_vertex>",
        `${POSITION_GLSL}
  #ifdef USE_INSTANCING
    vec2 alpineAt = instanceMatrix[3].xz;
  #else
    vec2 alpineAt = vAlpine.xz;
  #endif
  vSunlit = texture2D(uShadow, alpineAt / uSize + 0.5).r;
  ${opts.vary ? "vColor.rgb *= 0.72 + 0.5 * fract(sin(dot(alpineAt, vec2(12.9898, 78.233))) * 43758.5453);" : ""}
  ${opts.ribbon ? "vSide = side;" : ""}
  #include <project_vertex>`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${UNIFORMS_GLSL}\n${SKY_GLSL}\nvarying vec3 vAlpine;\nvarying float vSunlit;${opts.ribbon ? "\nvarying float vSide;" : ""}`)
      // trails: soft edges, and only a tint on the snow once you're down among them
      .replace("#include <color_fragment>", `#include <color_fragment>${opts.ribbon ? "\ndiffuseColor.a *= (1.0 - smoothstep(0.45, 1.0, abs(vSide))) * mix(0.45, 1.0, smoothstep(200.0, 1800.0, distance(cameraPosition, vAlpine)));" : ""}`)
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vSunlit;")
      .replace("#include <tonemapping_fragment>", HAZE_GLSL);
  };
  return mat;
}

/** The ground: snow, wind texture, rock, forest floor and distant canopy, plus the slope / aspect layers. */
export function groundMaterial(u: AlpineUniforms): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, fog: false, side: THREE.DoubleSide });
  mat.defines = { ALPINE_GROUND: 1 };
  mat.customProgramCacheKey = () => "gapr-ground-1";
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAlpine;")
      .replace("#include <project_vertex>", `${POSITION_GLSL}\n#include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
${UNIFORMS_GLSL}
${SKY_GLSL}
uniform float uLayerMode;
uniform float uContourStep;
varying vec3 vAlpine;`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
  vec2 at = vAlpine.xz / uSize + 0.5;
  float camDist = distance(cameraPosition, vAlpine);
  vec3 relief = texture2D(uRelief, at).rgb;
  vec2 nxz = relief.rg * 2.0 - 1.0;
  vec3 trueN = vec3(nxz.x, sqrt(max(0.02, 1.0 - dot(nxz, nxz))), nxz.y);
  float openSky = relief.b;
  vec4 cover = texture2D(uCover, at);

  vec4 broad = texture2D(uNoise, vAlpine.xz / 830.0);
  vec4 mid = texture2D(uNoise, vAlpine.zx / 137.0);
  vec4 fine = texture2D(uNoise, vAlpine.xz / 23.0);
  float near = 1.0 - smoothstep(250.0, 1500.0, camDist);
  float mids = 1.0 - smoothstep(1500.0, 7000.0, camDist);

  // rock where the survey found it, or where it's simply too steep to hold snow; ragged at the edges
  float steep = 1.0 - trueN.y;
  float ragged = (mid.r - 0.5) * 0.9 * mids + (fine.r - 0.5) * 0.7 * near + (broad.r - 0.5) * 0.35;
  float rock = smoothstep(0.42, 0.62, cover.r * 0.85 + smoothstep(0.24, 0.55, steep) * 0.55 + ragged * (0.35 + 0.65 * smoothstep(0.02, 0.4, cover.r + steep)));
  float strata = texture2D(uNoise, vec2(vAlpine.y / 70.0, (vAlpine.x + vAlpine.z) / 240.0)).r;
  vec3 rockCol = mix(vec3(0.15, 0.14, 0.135), vec3(0.40, 0.365, 0.33), clamp(strata * 0.75 + (fine.r - 0.5) * near + broad.r * 0.25, 0.0, 1.0));

  vec3 snow = mix(vec3(0.80, 0.84, 0.90), vec3(0.90, 0.915, 0.935), clamp(broad.r * 0.7 + mid.r * 0.5 * mids, 0.0, 1.0));
  vec3 ground = mix(snow, rockCol, rock);

  // forest: shaded floor up close, and the canopy itself from far off, where only some trees are drawn
  float far = smoothstep(700.0, 5000.0, camDist);
  float stipple = 1.0 - smoothstep(2500.0, 6500.0, camDist);
  float clump = mix(0.5, mid.r * 0.5 + mix(0.5, fine.r, stipple) * 0.5, mids);
  float pines = smoothstep(0.12, 0.88, cover.g + (clump - 0.5) * 1.5 * smoothstep(0.0, 0.5, cover.g));
  float bare = smoothstep(0.12, 0.88, cover.b + (clump - 0.5) * 1.8 * smoothstep(0.0, 0.5, cover.b));
  ground = mix(ground, mix(vec3(0.20, 0.18, 0.165), vec3(0.50, 0.47, 0.46), clump), bare * mix(0.2, 0.42, far));
  ground = mix(ground, mix(vec3(0.022, 0.034, 0.028), vec3(0.09, 0.118, 0.105), clump * clump * 1.5), pines * mix(0.55, 0.88, far));
  diffuseColor.rgb *= ground;`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
  {
    // wind texture on open snow and roughness on rock, fading out before it can shimmer
    vec2 bump = (mid.gb - 0.5) * mix(0.22, 1.0, max(rock, pines * 0.8)) * mids * (1.0 - 0.75 * cover.a);
    bump += (fine.gb - 0.5) * mix(0.16, 1.1, rock) * near;
    normal = normalize(mat3(viewMatrix) * normalize(vec3(trueN.x * uExag + bump.x, trueN.y, trueN.z * uExag + bump.y)));
  }`,
      )
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `#include <lights_fragment_end>
  {
    // tree lines throw shade onto the snow beside them, on the side away from the sun
    vec2 reach = uSun.xz / max(0.18, uSun.y) * 20.0 / uSize;
    vec4 up = texture2D(uCover, at + reach);
    vec4 up2 = texture2D(uCover, at + reach * 0.45);
    float shade = max(max(up.g, up2.g) * 0.8, max(up.b, up2.b) * 0.3) * (1.0 - pines * far);
    float sunlit = texture2D(uShadow, at).r * (1.0 - shade);
    reflectedLight.directDiffuse *= sunlit;
    reflectedLight.indirectDiffuse *= mix(0.45, 1.0, openSky * openSky) * (1.0 - 0.3 * shade);
  }`,
      )
      .replace(
        "#include <tonemapping_fragment>",
        /* glsl */ `
  // true slope angle or compass aspect over the snow, with 50 m contours
  if (uLayerMode > 0.5) {
    float slopeDeg = degrees(acos(clamp(normalize(trueN).y, 0.0, 1.0)));
    if (uLayerMode < 1.5) {
      vec3 tint = vec3(0.0);
      float alpha = 0.0;
      if (slopeDeg >= 45.0) { tint = vec3(0.155, 0.022, 0.69); alpha = 0.72; }
      else if (slopeDeg >= 40.0) { tint = vec3(0.52, 0.02, 0.66); alpha = 0.68; }
      else if (slopeDeg >= 35.0) { tint = vec3(0.87, 0.06, 0.06); alpha = 0.64; }
      else if (slopeDeg >= 30.0) { tint = vec3(0.91, 0.34, 0.003); alpha = 0.60; }
      else if (slopeDeg >= 27.0) { tint = vec3(0.91, 0.67, 0.11); alpha = 0.54; }
      gl_FragColor.rgb = mix(gl_FragColor.rgb, tint, alpha);
    } else if (slopeDeg > 8.0) {
      // N icy blue, E teal, S warm amber, W violet
      float a = mod(atan(trueN.x, -trueN.z) + 6.2831853, 6.2831853) / 1.5707963;
      vec3 cN = vec3(0.043, 0.223, 0.91);
      vec3 cE = vec3(0.007, 0.477, 0.38);
      vec3 cS = vec3(0.955, 0.17, 0.008);
      vec3 cW = vec3(0.393, 0.09, 0.93);
      vec3 aspectCol = a < 1.0 ? mix(cN, cE, a) : a < 2.0 ? mix(cE, cS, a - 1.0) : a < 3.0 ? mix(cS, cW, a - 2.0) : mix(cW, cN, a - 3.0);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, aspectCol, smoothstep(8.0, 22.0, slopeDeg) * 0.6);
    }
    float band = vAlpine.y / uContourStep;
    float line = 1.0 - smoothstep(0.0, 1.15, abs(fract(band - 0.5) - 0.5) / max(fwidth(band), 0.0001));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.05, 0.08, 0.14), line * 0.22);
  }
${HAZE_GLSL}`,
      );
  };
  return mat;
}

function dataTexture(bytes: Uint8Array | Uint8ClampedArray, w: number, h: number, format: THREE.PixelFormat, mips: boolean) {
  const t = new THREE.DataTexture(bytes as Uint8Array<ArrayBuffer>, w, h, format);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = mips;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

let noiseBytes: Uint8Array | null = null;
/** Tileable cloud noise: r = height, g/b = its slope (for bumps), a = finer grain. Same on every visit. */
function noiseTexture() {
  const N = 256;
  if (!noiseBytes) {
    const rand = rng(7);
    const h = new Float32Array(N * N);
    const grain = new Float32Array(N * N);
    for (let o = 0; o < 6; o++) {
      const n = 4 << o;
      const g = Float32Array.from({ length: n * n }, rand);
      const amp = 0.5 ** o;
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const fx = (x / N) * n;
          const fy = (y / N) * n;
          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          let u = fx - x0;
          let v = fy - y0;
          u = u * u * (3 - 2 * u);
          v = v * v * (3 - 2 * v);
          const x1 = (x0 + 1) % n;
          const y1 = (y0 + 1) % n;
          const val = (g[y0 * n + x0] * (1 - u) + g[y0 * n + x1] * u) * (1 - v) + (g[y1 * n + x0] * (1 - u) + g[y1 * n + x1] * u) * v;
          h[y * N + x] += (val - 0.5) * amp;
          if (o > 3) grain[y * N + x] += val * 0.5;
        }
    }
    const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    noiseBytes = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)];
        const dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
        noiseBytes.set([byte(0.5 + h[i] * 0.85), byte(0.5 - dx * 3.2), byte(0.5 - dy * 3.2), byte(grain[i])], i * 4);
      }
  }
  const t = dataTexture(noiseBytes, N, N, THREE.RGBAFormat, true);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Fetches a mountain's baked relief image; null when there isn't one (the viewer works one out instead). */
export async function loadRelief(slug: string): Promise<THREE.Texture | null> {
  if (slug.startsWith("global-") || typeof createImageBitmap === "undefined") return null;
  try {
    const res = await fetch(mountainReliefUrl(slug));
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const t = new THREE.Texture(bitmap);
    t.flipY = false;
    t.needsUpdate = true;
    return t;
  } catch {
    return null;
  }
}

export interface CoverSources {
  cliffs: ReturnType<typeof cliffIndex>;
  /** trees as planted: the ground cover on mountains with no satellite forest layer */
  spots: Record<TreeKind, { x: number; z: number }[]>;
  /** true on cut runs, lift lines and parks */
  isCut: (x: number, z: number) => boolean;
}

/** r = rock, g = evergreens, b = bare trees and scrub, a = cut runs. */
function coverTexture(data: MountainData, terrain: Terrain, src: CoverSources) {
  const { widthM, depthM } = terrain;
  const cell = Math.max(10, Math.max(widthM, depthM) / 1024);
  const cols = Math.max(2, Math.round(widthM / cell));
  const rows = Math.max(2, Math.round(depthM / cell));
  const px = new Uint8Array(cols * rows * 4);
  const add = (x: number, z: number, channel: number, amount: number) => {
    const c = Math.floor((x / widthM + 0.5) * cols);
    const r = Math.floor((z / depthM + 0.5) * rows);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = (r * cols + c) * 4 + channel;
    px[i] = Math.min(255, px[i] + amount);
  };
  const forest = data.forest;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = ((c + 0.5) / cols - 0.5) * widthM;
      const z = ((r + 0.5) / rows - 0.5) * depthM;
      const i = (r * cols + c) * 4;
      if (src.isCut(x, z)) {
        px[i + 3] = 255;
        continue;
      }
      if (!forest) continue;
      const fc = Math.floor((x + widthM / 2) / forest.cellM);
      const fr = Math.floor((z + depthM / 2) / forest.cellM);
      const v = fc < forest.cols && fr < forest.rows ? forest.cells[fr * forest.cols + fc] : "0";
      if (v === "1") px[i + 1] = 255;
      else if (v === "2" || v === "3") px[i + 2] = 255;
    }
  if (!forest)
    for (const kind of Object.keys(src.spots) as TreeKind[])
      for (const t of src.spots[kind])
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) add(t.x + dx * cell, t.z + dz * cell, kind === "pine" ? 1 : 2, dx || dz ? 60 : 150);
  // soften the 20 m forest cells so tree lines don't come out as squares
  const soft = new Uint8Array(px);
  for (let r = 1; r < rows - 1; r++)
    for (let c = 1; c < cols - 1; c++) {
      const i = (r * cols + c) * 4;
      if (px[i + 3]) continue;
      for (const k of [1, 2]) {
        let sum = 0;
        for (let dr = -4 * cols; dr <= 4 * cols; dr += 4 * cols) sum += px[i + k + dr - 4] + px[i + k + dr] + px[i + k + dr + 4];
        soft[i + k] = sum / 9;
      }
    }
  const perCell = 255 * Math.min(1, (src.cliffs.cellSize / cell) ** 2);
  for (const rock of src.cliffs.cells) add(rock.x, rock.z, 0, perCell);
  for (let i = 0; i < px.length; i += 4) soft[i] = px[i];
  return dataTexture(soft, cols, rows, THREE.RGBAFormat, true);
}

export function createSurface(data: MountainData, terrain: Terrain, relief: THREE.Texture | null, cover: CoverSources) {
  const { cols, rows, widthM, depthM, exaggeration } = terrain;
  const reliefTex = relief ?? dataTexture(computeRelief(data.grid.heights, cols, rows, widthM / (cols - 1), depthM / (rows - 1)), cols, rows, THREE.RGBAFormat, true);
  reliefTex.colorSpace = THREE.NoColorSpace;
  reliefTex.minFilter = THREE.LinearMipmapLinearFilter;
  reliefTex.magFilter = THREE.LinearFilter;
  reliefTex.anisotropy = 4;

  // Heights for the shadow sweep, on a grid fine enough for a clean edge
  const sc = Math.max(2, Math.min(640, cols * 2));
  const sr = Math.max(2, Math.min(640, rows * 2));
  const cellX = widthM / sc;
  const cellZ = depthM / sr;
  const heights = new Float32Array(sc * sr);
  for (let r = 0; r < sr; r++) for (let c = 0; c < sc; c++) heights[r * sc + c] = terrain.yAt((c + 0.5) * cellX - widthM / 2, (r + 0.5) * cellZ - depthM / 2);
  const shadowTex = dataTexture(new Uint8Array(sc * sr).fill(255), sc, sr, THREE.RedFormat, false);

  const uniforms: AlpineUniforms = {
    uRelief: { value: reliefTex },
    uCover: { value: coverTexture(data, terrain, cover) },
    uShadow: { value: shadowTex },
    uNoise: { value: noiseTexture() },
    uSize: { value: new THREE.Vector2(widthM, depthM) },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uZenith: { value: new THREE.Color() },
    uMid: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uMist: { value: new THREE.Color() },
    uHaze: { value: Math.max(widthM, depthM) * 5 },
    uExag: { value: exaggeration },
    uLayerMode: { value: 0 },
    uContourStep: { value: 50 * exaggeration },
  };
  /** Points the sun and redraws which slopes sit in a ridge's shadow. */
  const setSun = (dir: THREE.Vector3) => {
    if (uniforms.uSun.value.equals(dir)) return;
    uniforms.uSun.value.copy(dir);
    (shadowTex.image.data as Uint8Array).set(castShadows(heights, sc, sr, cellX, cellZ, [dir.x, dir.y, dir.z]));
    shadowTex.needsUpdate = true;
  };
  return {
    uniforms,
    setSun,
    dispose: () => {
      for (const t of [uniforms.uRelief, uniforms.uCover, uniforms.uShadow, uniforms.uNoise]) t.value.dispose();
      (reliefTex.image as { close?: () => void } | null)?.close?.();
    },
  };
}
export type Surface = ReturnType<typeof createSurface>;
