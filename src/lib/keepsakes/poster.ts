/**
 * Pure Swiss Topo Poster SVG generator + browser PNG rasterizer (zero DOM deps for SVG generation).
 * Renders an 1800×2400 (18×24" 3:4 print aspect) museum-grade poster of any ski day or resort.
 */
import { feet, miles, mph, prettyDate } from "@/lib/format";
import { bandOpacity, contourPaths, createProjector, elevationBands, pathD } from "@/lib/mountain/map2d";
import type { MountainData } from "@/lib/mountain/types";

export type PosterStyle = "paper" | "blueprint" | "obsidian";

export interface PosterInput {
  resortName: string | null;
  localDate: string;
  skierName: string;
  verticalM: number;
  uphillM: number;
  distanceM: number;
  maxSpeedMps: number;
  runCount: number;
  peakEleM: number;
  /** Downsampled [lon, lat] points for the full day track */
  trackPoints: [number, number][];
  /** Optional split segments (e.g. run / lift / skin) for richer styling */
  segments?: { kind: string; coords: [number, number][] }[];
  mountain?: MountainData | null;
  style: PosterStyle;
  showWatermark?: boolean;
}

interface PosterPalette {
  label: string;
  paper: string;
  mapBg: string;
  frame: string;
  ink: string;
  inkSoft: string;
  bandFill: string;
  contour: string;
  contourMajor: string;
  resortRun: string;
  resortLift: string;
  track: string;
  trackCasing: string;
  accent: string;
}

export const POSTER_PALETTES: Record<PosterStyle, PosterPalette> = {
  paper: {
    label: "Swiss Paper",
    paper: "#f6f5f1",
    mapBg: "#ffffff",
    frame: "#161c26",
    ink: "#161c26",
    inkSoft: "#525e70",
    bandFill: "#79a8c9",
    contour: "rgba(22, 28, 38, 0.14)",
    contourMajor: "rgba(22, 28, 38, 0.28)",
    resortRun: "rgba(22, 28, 38, 0.20)",
    resortLift: "rgba(22, 28, 38, 0.34)",
    track: "#cf3c1f",
    trackCasing: "#ffffff",
    accent: "#cf3c1f",
  },
  blueprint: {
    label: "Blueprint Glacier",
    paper: "#0f2238",
    mapBg: "#132b46",
    frame: "#a5d8ff",
    ink: "#eaf5ff",
    inkSoft: "#8eb8d9",
    bandFill: "#38bdf8",
    contour: "rgba(165, 216, 255, 0.16)",
    contourMajor: "rgba(165, 216, 255, 0.32)",
    resortRun: "rgba(234, 245, 255, 0.22)",
    resortLift: "rgba(234, 245, 255, 0.38)",
    track: "#ffb84d",
    trackCasing: "#0f2238",
    accent: "#5cc8ff",
  },
  obsidian: {
    label: "Obsidian Foil",
    paper: "#090b10",
    mapBg: "#10141b",
    frame: "#e8edf5",
    ink: "#e8edf5",
    inkSoft: "#8b95a8",
    bandFill: "#5cc8ff",
    contour: "rgba(232, 237, 245, 0.12)",
    contourMajor: "rgba(232, 237, 245, 0.24)",
    resortRun: "rgba(232, 237, 245, 0.18)",
    resortLift: "rgba(167, 139, 250, 0.42)",
    track: "#5cc8ff",
    trackCasing: "#090b10",
    accent: "#ff7a59",
  },
};

function escXml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function fitBboxFromPoints(points: [number, number][]): [number, number, number, number] {
  if (!points.length) return [-111.55, 40.58, -111.45, 40.66];
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of points) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  const padLon = Math.max(0.008, (east - west) * 0.18);
  const padLat = Math.max(0.006, (north - south) * 0.18);
  return [west - padLon, south - padLat, east + padLon, north + padLat];
}

function fmtCoord(v: number, pos: string, neg: string): string {
  return `${Math.abs(v).toFixed(3)}°${v >= 0 ? pos : neg}`;
}

const POSTER_W = 1800;
const POSTER_H = 2400;
const MAP_X = 110;
const MAP_Y = 110;
const MAP_W = 1580;
const MAP_H = 1720;

export function buildPosterSvg(input: PosterInput): string {
  const pal = POSTER_PALETTES[input.style] ?? POSTER_PALETTES.paper;
  const bbox = input.mountain ? input.mountain.bbox : fitBboxFromPoints(input.trackPoints);
  const projRaw = createProjector(bbox, MAP_W);
  // Fit the projected bbox completely inside MAP_W x MAP_H while preserving true aspect ratio
  const fitScale = Math.min(MAP_W / Math.max(1, projRaw.width), MAP_H / Math.max(1, projRaw.height));
  const innerW = projRaw.width * fitScale;
  const innerH = projRaw.height * fitScale;
  const offsetX = MAP_X + (MAP_W - innerW) / 2;
  const offsetY = MAP_Y + (MAP_H - innerH) / 2;

  const proj = {
    width: innerW,
    height: innerH,
    project: (lon: number, lat: number): [number, number] => {
      const [x, y] = projRaw.project(lon, lat);
      return [x * fitScale, y * fitScale];
    },
  };

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${POSTER_W} ${POSTER_H}" width="${POSTER_W}" height="${POSTER_H}">`,
    `<defs>`,
    `<clipPath id="mapClip"><rect x="${MAP_X}" y="${MAP_Y}" width="${MAP_W}" height="${MAP_H}" /></clipPath>`,
    `</defs>`,
    `<rect width="${POSTER_W}" height="${POSTER_H}" fill="${pal.paper}" />`,
    // Subtle outer border
    `<rect x="44" y="44" width="${POSTER_W - 88}" height="${POSTER_H - 88}" fill="none" stroke="${pal.frame}" stroke-opacity="0.18" stroke-width="2" />`,
    // Map frame background
    `<rect x="${MAP_X}" y="${MAP_Y}" width="${MAP_W}" height="${MAP_H}" fill="${pal.mapBg}" stroke="${pal.frame}" stroke-opacity="0.85" stroke-width="3" />`,
    `<g clip-path="url(#mapClip)">`,
    `<g transform="translate(${offsetX.toFixed(1)}, ${offsetY.toFixed(1)})">`,
  );

  if (input.mountain) {
    const bands = elevationBands(input.mountain.grid, { width: innerW, height: innerH });
    bands.forEach((b, i) => {
      const op = bandOpacity(i, bands.length);
      if (op > 0) parts.push(`<path d="${b.d}" fill="${pal.bandFill}" fill-opacity="${(op * 0.65).toFixed(3)}" />`);
    });
    const contours = contourPaths(input.mountain.grid, { width: innerW, height: innerH }, { target: 22 });
    for (const c of contours) {
      parts.push(
        `<path d="${c.d}" fill="none" stroke="${c.major ? pal.contourMajor : pal.contour}" stroke-width="${c.major ? 1.8 : 0.9}" />`,
      );
    }
    for (const run of input.mountain.runs) {
      if (run.coords.length < 2) continue;
      parts.push(
        `<path d="${pathD(run.coords, proj)}" fill="none" stroke="${pal.resortRun}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`,
      );
    }
    for (const lift of input.mountain.lifts) {
      if (lift.coords.length < 2) continue;
      parts.push(
        `<path d="${pathD(lift.coords, proj)}" fill="none" stroke="${pal.resortLift}" stroke-width="1.6" stroke-dasharray="6 6" stroke-linecap="round" />`,
      );
    }
  } else {
    // Minimal cartographic grid for backcountry days without a prebuilt mountain JSON
    for (let i = 1; i < 6; i++) {
      const gx = (innerW * i) / 6;
      const gy = (innerH * i) / 6;
      parts.push(
        `<line x1="${gx.toFixed(1)}" y1="0" x2="${gx.toFixed(1)}" y2="${innerH.toFixed(1)}" stroke="${pal.contour}" stroke-width="1.2" />`,
        `<line x1="0" y1="${gy.toFixed(1)}" x2="${innerW.toFixed(1)}" y2="${gy.toFixed(1)}" stroke="${pal.contour}" stroke-width="1.2" />`,
      );
    }
  }

  // Skier GPS lines (run segments highlighted; fallback to full track)
  const runSegs = (input.segments ?? []).filter((s) => s.kind === "run" && s.coords.length >= 2);
  if (runSegs.length > 0) {
    for (const seg of input.segments ?? []) {
      if (seg.coords.length < 2 || seg.kind === "run") continue;
      const d = pathD(seg.coords, proj);
      parts.push(
        `<path d="${d}" fill="none" stroke="${pal.resortLift}" stroke-width="2.6" stroke-dasharray="${seg.kind === "lift" ? "7 7" : "3 5"}" stroke-linecap="round" />`,
      );
    }
    for (const seg of runSegs) {
      const d = pathD(seg.coords, proj);
      parts.push(
        `<path d="${d}" fill="none" stroke="${pal.trackCasing}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.92" />`,
        `<path d="${d}" fill="none" stroke="${pal.track}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
      );
    }
  } else if (input.trackPoints.length >= 2) {
    const d = pathD(input.trackPoints, proj);
    parts.push(
      `<path d="${d}" fill="none" stroke="${pal.trackCasing}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.92" />`,
      `<path d="${d}" fill="none" stroke="${pal.track}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }

  // Peak marker
  if (input.mountain?.peaks?.length) {
    for (const pk of input.mountain.peaks.slice(0, 4)) {
      const [px, py] = proj.project(pk.coord[0], pk.coord[1]);
      parts.push(
        `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="${pal.ink}" />`,
        `<text x="${(px + 9).toFixed(1)}" y="${(py + 4).toFixed(1)}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="18" font-weight="600" fill="${pal.ink}" fill-opacity="0.72">${escXml(pk.name.toUpperCase())}</text>`,
      );
    }
  }

  parts.push(`</g>`, `</g>`);

  // Coordinate ticks around the frame
  const midLat = (bbox[1] + bbox[3]) / 2;
  const midLon = (bbox[0] + bbox[2]) / 2;
  parts.push(
    `<text x="${MAP_X}" y="${MAP_Y - 18}" font-family="ui-monospace, monospace" font-size="20" fill="${pal.inkSoft}" letter-spacing="2">${escXml(fmtCoord(midLat, "N", "S"))} · ${escXml(fmtCoord(midLon, "E", "W"))}</text>`,
    `<text x="${MAP_X + MAP_W}" y="${MAP_Y - 18}" text-anchor="end" font-family="ui-monospace, monospace" font-size="20" fill="${pal.inkSoft}" letter-spacing="2">GAPR TOPO EDITION</text>`,
  );

  // Editorial bottom title & telemetry block
  const title = (input.resortName ?? (input.uphillM > 0 ? "Backcountry Tour" : "Alpine Day")).toUpperCase();
  const titleSize = title.length > 26 ? 62 : title.length > 18 ? 78 : 94;
  const subtitle = `${prettyDate(input.localDate)}  ·  ${input.skierName}`.toUpperCase();

  parts.push(
    `<text x="${MAP_X}" y="1950" font-family="ui-sans-serif, system-ui, Helvetica, sans-serif" font-size="${titleSize}" font-weight="800" fill="${pal.ink}" letter-spacing="-1">${escXml(title)}</text>`,
    `<text x="${MAP_X}" y="2005" font-family="ui-monospace, monospace" font-size="26" font-weight="500" fill="${pal.inkSoft}" letter-spacing="3">${escXml(subtitle)}</text>`,
    `<line x1="${MAP_X}" y1="2052" x2="${MAP_X + MAP_W}" y2="2052" stroke="${pal.frame}" stroke-opacity="0.28" stroke-width="2" />`,
  );

  const stats: [string, string][] = [
    ["VERTICAL", `${feet(input.verticalM)} FT`],
    ["RUNS", String(input.runCount)],
    ["DISTANCE", `${miles(input.distanceM)} MI`],
    ["TOP SPEED", `${mph(input.maxSpeedMps)} MPH`],
    ["PEAK", `${feet(input.peakEleM)} FT`],
  ];
  const colW = MAP_W / stats.length;
  stats.forEach(([label, val], i) => {
    const sx = MAP_X + i * colW;
    parts.push(
      `<text x="${sx.toFixed(1)}" y="2112" font-family="ui-monospace, monospace" font-size="20" font-weight="600" fill="${pal.inkSoft}" letter-spacing="3">${escXml(label)}</text>`,
      `<text x="${sx.toFixed(1)}" y="2176" font-family="ui-monospace, monospace" font-size="48" font-weight="700" fill="${i === 0 ? pal.accent : pal.ink}">${escXml(val)}</text>`,
    );
  });

  // Footer attribution / optional watermark
  const footerText = input.showWatermark !== false ? "GAPR · AD-FREE SKI ATLAS" : "PRINTED FOR PERSONAL COLLECTION";
  parts.push(
    `<line x1="${MAP_X}" y1="2232" x2="${MAP_X + MAP_W}" y2="2232" stroke="${pal.frame}" stroke-opacity="0.16" stroke-width="1.5" />`,
    `<text x="${MAP_X}" y="2276" font-family="ui-monospace, monospace" font-size="20" fill="${pal.inkSoft}" letter-spacing="3">${escXml(footerText)}</text>`,
    `<text x="${MAP_X + MAP_W}" y="2276" text-anchor="end" font-family="ui-monospace, monospace" font-size="20" fill="${pal.inkSoft}" letter-spacing="2">${escXml(pal.label.toUpperCase())}</text>`,
    `</svg>`,
  );

  return parts.join("\n");
}

/** Browser helper: rasterizes the poster SVG into a crisp print-ready PNG Blob. */
export async function renderPosterPng(svg: string, width = 2400, height = 3200): Promise<Blob> {
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Couldn't rasterize poster SVG."));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG export failed."))), "image/png"),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
