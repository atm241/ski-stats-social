/**
 * 1-tap share card renderer: draws a day's telemetry onto an HTML5 <canvas> and exports a PNG.
 * Client-only at call time (renderShareCardBlob touches `document`), but importing this module is
 * side-effect free so the pure geometry helpers can be unit tested in Node.
 */
import { LOGO } from "@/lib/brand";
import { feet, miles, mph, prettyDate } from "@/lib/format";

export type ShareCardFormat = "feed" | "story" | "sticker";
export type ShareCardTheme = "obsidian" | "alpenglow" | "paper";
export const SHARE_CARD_THEMES: readonly ShareCardTheme[] = ["obsidian", "alpenglow", "paper"];

export const SHARE_CARD_SIZE: Record<ShareCardFormat, { width: number; height: number }> = {
  feed: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
  sticker: { width: 1080, height: 1080 },
};

export interface ShareCardData {
  skierName: string;
  /** same-origin profile photo URL; drawn clipped into the skier badge instead of the initial */
  avatarUrl?: string | null;
  resortName: string | null;
  /** YYYY-MM-DD */
  localDate: string;
  kind: string;
  verticalM: number;
  uphillM: number;
  maxSpeedMps: number;
  runCount: number;
  distanceM: number;
  caption: string | null;
  /** [lon, lat] pairs, ideally pre-downsampled */
  trackPoints: [number, number][];
  /** index into trackPoints of the highest point, marked with a coral dot */
  peakIndex?: number;
}

export interface ShareCardOptions extends ShareCardData {
  format: ShareCardFormat;
  theme: ShareCardTheme;
  /** draw this DayPhoto as the background; null/undefined → telemetry background */
  photoId?: string | null;
  /** resolved CSS font-family lists; defaults to the page's Geist variables */
  fonts?: { sans: string; mono: string };
}

export interface ShareCardPalette {
  /** light editorial paper styling (dark ink on paper) vs. dark night styling */
  light: boolean;
  bg0: string;
  bg1: string;
  /** "r, g, b" of bg0, for translucent fills */
  bgRgb: string;
  ink: string;
  inkSoft: string;
  /** stat labels + skier subtitle */
  labelInk: string;
  mark: string;
  trackA: string;
  trackB: string;
  dot: string;
  vert: string;
  speed: string;
  /** `#RRGGBB` tint of the radial glow from the top edge */
  glow: string;
  contourLine: string;
  /** optional filled bands between every few contour lines (Swiss-topo style) */
  contourBand: string | null;
  /** crisp casing behind the track; null → dark carved shadow + neon glow */
  casing: string | null;
  pillFill: string;
  pillBorder: string;
  stickerFill: string;
  /** opacity of the telemetry gradient drawn over the sticker fill */
  stickerBgAlpha: number;
  stickerBorder: string;
  /** photo mode: darkening scrim under the text, or a clean paper data strip */
  photoFooter: "scrim" | "paper";
}

type Palette = ShareCardPalette;

export const SHARE_CARD_PALETTES: Record<ShareCardTheme, ShareCardPalette> = {
  obsidian: {
    light: false,
    bg0: "#090B10",
    bg1: "#101A2C",
    bgRgb: "9, 11, 16",
    ink: "#E8EDF5",
    inkSoft: "#8B95A8",
    labelInk: "rgba(232, 237, 245, 0.9)",
    mark: "#5CC8FF",
    trackA: "#5CC8FF",
    trackB: "#34D399",
    dot: "#FF7A59",
    vert: "#34D399",
    speed: "#FF7A59",
    glow: "#5CC8FF",
    contourLine: "rgba(232, 237, 245, 0.05)",
    contourBand: null,
    casing: null,
    pillFill: "rgba(9, 11, 16, 0.85)",
    pillBorder: "rgba(232, 237, 245, 0.15)",
    stickerFill: "rgba(9, 11, 16, 0.55)",
    stickerBgAlpha: 0.82,
    stickerBorder: "rgba(232, 237, 245, 0.18)",
    photoFooter: "scrim",
  },
  alpenglow: {
    light: false,
    bg0: "#151120",
    bg1: "#2A1829",
    bgRgb: "21, 17, 32",
    ink: "#E7DFF5",
    inkSoft: "#DFC0B8",
    labelInk: "rgba(231, 223, 245, 0.9)",
    mark: "#FF7A59",
    trackA: "#7BD0FF",
    trackB: "#FFC640",
    dot: "#FF7A59",
    vert: "#FF7A59",
    speed: "#FFC640",
    glow: "#7BD0FF",
    contourLine: "rgba(231, 223, 245, 0.05)",
    contourBand: null,
    casing: null,
    pillFill: "rgba(21, 17, 32, 0.85)",
    pillBorder: "rgba(231, 223, 245, 0.15)",
    stickerFill: "rgba(21, 17, 32, 0.55)",
    stickerBgAlpha: 0.82,
    stickerBorder: "rgba(231, 223, 245, 0.18)",
    photoFooter: "scrim",
  },
  // Swiss Topo Paper: warm architectural paper, slate-blue contours, deep ink type, vermilion route
  paper: {
    light: true,
    bg0: "#F6F5F1",
    bg1: "#EAE7DF",
    bgRgb: "246, 245, 241",
    ink: "#1C2330",
    inkSoft: "#5B6475",
    labelInk: "#5B6475",
    mark: "#E2482B",
    trackA: "#E2482B",
    trackB: "#E2482B",
    dot: "#E2482B",
    vert: "#E2482B",
    speed: "#E2482B",
    glow: "#86B3D1",
    contourLine: "rgba(28, 35, 48, 0.08)",
    contourBand: "rgba(134, 179, 209, 0.18)",
    casing: "#FFFFFF",
    pillFill: "rgba(255, 255, 255, 0.92)",
    pillBorder: "rgba(28, 35, 48, 0.18)",
    stickerFill: "rgba(246, 245, 241, 0.94)",
    stickerBgAlpha: 0,
    stickerBorder: "rgba(28, 35, 48, 0.22)",
    photoFooter: "paper",
  },
};

/** WCAG 2.x contrast ratio between two opaque `#RRGGBB` colors (1–21). */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export const MAX_CARD_TRACK_POINTS = 120;
export const MAX_CAPTION_CHARS = 90;

/** Evenly samples at most `max` items, always keeping the first and last. */
export function downsample<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items.slice();
  if (max <= 1) return items.slice(0, Math.max(0, max));
  const out: T[] = [];
  for (let i = 0; i < max; i++) out.push(items[Math.round((i * (items.length - 1)) / (max - 1))]);
  return out;
}

/**
 * Projects [lon, lat] points into a `width × height` box (north up), uniformly scaled so the track's
 * shape is preserved and centered inside `padding`. Drops non-finite points; caps at `maxPoints`.
 */
export function normalizeTrackForCard(
  points: [number, number][],
  { width = 1, height = 1, padding = 0, maxPoints = MAX_CARD_TRACK_POINTS }: { width?: number; height?: number; padding?: number; maxPoints?: number } = {},
): { x: number; y: number }[] {
  const valid = downsample(
    points.filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat)),
    maxPoints,
  );
  if (valid.length === 0) return [];
  const cx = width / 2;
  const cy = height / 2;
  const meanLat = valid.reduce((s, p) => s + p[1], 0) / valid.length;
  const kx = Math.cos((meanLat * Math.PI) / 180); // shrink longitude so the shape isn't stretched
  const xs = valid.map(([lon]) => lon * kx);
  const ys = valid.map(([, lat]) => -lat); // canvas y grows downward
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const innerW = Math.max(0, width - 2 * padding);
  const innerH = Math.max(0, height - 2 * padding);
  if (spanX === 0 && spanY === 0) return valid.map(() => ({ x: cx, y: cy }));
  const scale = Math.min(spanX > 0 ? innerW / spanX : Infinity, spanY > 0 ? innerH / spanY : Infinity);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  return xs.map((x, i) => ({ x: cx + (x - midX) * scale, y: cy + (ys[i] - midY) * scale }));
}

/** Trims a caption to `max` characters on a word boundary where possible, with an ellipsis. */
export function truncateCaption(caption: string | null | undefined, max = MAX_CAPTION_CHARS): string {
  const clean = (caption ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!-]+$/, "")}…`;
}

/* ───────────────────────────── drawing ───────────────────────────── */

type Ctx = CanvasRenderingContext2D;
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const KIND_LABEL: Record<string, string> = { resort: "Resort", backcountry: "Backcountry", mixed: "Resort + uphill" };

const photoCache = new Map<string, Promise<HTMLImageElement>>();

function loadImage(src: string): Promise<HTMLImageElement> {
  let p = photoCache.get(src);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load photo"));
      img.src = src;
    });
    p.catch(() => photoCache.delete(src));
    photoCache.set(src, p);
  }
  return p;
}

const loadPhoto = (photoId: string) => loadImage(`/api/photos/${encodeURIComponent(photoId)}`);

/** The skier's profile photo for the badge; a missing/broken avatar just falls back to the initial. */
const loadAvatar = (url: string | null | undefined) => (url ? loadImage(url).catch(() => null) : Promise.resolve(null));

function pageFonts(): { sans: string; mono: string } {
  const css = getComputedStyle(document.body);
  const sans = css.getPropertyValue("--font-geist").trim();
  const mono = css.getPropertyValue("--font-geist-mono").trim();
  return {
    sans: `${sans ? `${sans}, ` : ""}ui-sans-serif, system-ui, -apple-system, sans-serif`,
    mono: `${mono ? `${mono}, ` : ""}ui-monospace, SFMono-Regular, Menlo, monospace`,
  };
}

function setSpacing(ctx: Ctx, px: number) {
  if ("letterSpacing" in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${px}px`;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Shortens `text` with an ellipsis until it fits in `maxW` at the current font. */
function fit(ctx: Ctx, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function drawTelemetryBackground(ctx: Ctx, f: Rect, pal: Palette, alpha: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(f.x, f.y, f.x + f.w * 0.35, f.y + f.h);
  g.addColorStop(0, pal.bg0);
  g.addColorStop(1, pal.bg1);
  ctx.fillStyle = g;
  ctx.fillRect(f.x, f.y, f.w, f.h);
  ctx.restore();

  // alpine glow from the top, like the app canvas
  const glow = ctx.createRadialGradient(f.x + f.w / 2, f.y, 0, f.x + f.w / 2, f.y, f.w * 0.8);
  glow.addColorStop(0, hexA(pal.glow, 0.14));
  glow.addColorStop(1, hexA(pal.glow, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(f.x, f.y, f.w, f.h);

  // subtle topographic contours (deterministic, so the preview doesn't flicker)
  const gap = 46;
  const contourY = (y0: number, k: number, x: number) => {
    const t = (x - f.x) / f.w;
    return y0 + 34 * Math.sin(t * 5.2 + k * 0.55) + 18 * Math.sin(t * 11.7 - k * 0.9) + 60 * Math.exp(-((t - 0.62) ** 2) / 0.03) * Math.cos(k * 0.35);
  };
  const xs: number[] = [];
  for (let x = f.x; x <= f.x + f.w + 8; x += 8) xs.push(x);
  ctx.save();
  // Swiss-topo style: tint every 4th band between neighbouring contours
  if (pal.contourBand) {
    ctx.fillStyle = pal.contourBand;
    for (let k = 0, y0 = f.y + 40; y0 < f.y + f.h + 80; k++, y0 += gap) {
      if (k % 4 !== 1) continue;
      ctx.beginPath();
      xs.forEach((x, i) => (i === 0 ? ctx.moveTo(x, contourY(y0, k, x)) : ctx.lineTo(x, contourY(y0, k, x))));
      for (let i = xs.length - 1; i >= 0; i--) ctx.lineTo(xs[i], contourY(y0 + gap, k + 1, xs[i]));
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.strokeStyle = pal.contourLine;
  ctx.lineWidth = 2;
  for (let k = 0, y0 = f.y + 40; y0 < f.y + f.h + 80; k++, y0 += gap) {
    ctx.beginPath();
    xs.forEach((x, i) => (i === 0 ? ctx.moveTo(x, contourY(y0, k, x)) : ctx.lineTo(x, contourY(y0, k, x))));
    ctx.stroke();
  }
  ctx.restore();
}

function drawPhotoBackground(ctx: Ctx, f: Rect, img: HTMLImageElement, pal: Palette) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.max(f.w / iw, f.h / ih);
  const sw = f.w / scale;
  const sh = f.h / scale;
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, f.x, f.y, f.w, f.h);
  if (pal.photoFooter === "paper") {
    // keep the photo vivid: a soft top vignette only; the text sits on a paper strip (drawPaperStrip)
    const v = ctx.createLinearGradient(0, f.y, 0, f.y + f.h * 0.35);
    v.addColorStop(0, "rgba(0, 0, 0, 0.18)");
    v.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = v;
    ctx.fillRect(f.x, f.y, f.w, f.h);
    return;
  }
  const s = ctx.createLinearGradient(0, f.y, 0, f.y + f.h);
  s.addColorStop(0, `rgba(${pal.bgRgb}, 0.25)`);
  s.addColorStop(0.45, `rgba(${pal.bgRgb}, 0.45)`);
  s.addColorStop(0.72, `rgba(${pal.bgRgb}, 0.82)`);
  s.addColorStop(1, `rgba(${pal.bgRgb}, 0.96)`);
  ctx.fillStyle = s;
  ctx.fillRect(f.x, f.y, f.w, f.h);
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** A crisp rounded paper card (Polaroid / print-magazine strip) with a hairline ink border. */
function drawPaperPanel(ctx: Ctx, r: Rect, radius: number, pal: Palette) {
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, r.x, r.y, r.w, r.h, radius);
  ctx.fillStyle = `rgba(${pal.bgRgb}, 0.97)`;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 2;
  ctx.strokeStyle = hexA(pal.ink, 0.12);
  ctx.stroke();
  ctx.restore();
}

/** Photo + paper theme: an editorial data strip behind the bottom block (whose top edge is `blockTop`). */
function drawPaperStrip(ctx: Ctx, f: Rect, pad: number, blockTop: number, pal: Palette) {
  const m = Math.round(pad * 0.5);
  const r: Rect = { x: f.x + pad - m, y: blockTop - m, w: f.w - (pad - m) * 2, h: f.y + f.h - (pad - m) - (blockTop - m) };
  drawPaperPanel(ctx, r, 28, pal);
  ctx.fillStyle = pal.mark; // vermilion editorial tab
  ctx.fillRect(r.x + m, r.y, 72, 6);
}

function drawTrack(ctx: Ctx, data: ShareCardData, box: Rect, pal: Palette, weight: number) {
  const pts = normalizeTrackForCard(data.trackPoints, { width: box.w, height: box.h, padding: weight * 3 }).map((p) => ({ x: p.x + box.x, y: p.y + box.y }));
  if (pts.length < 2) return;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const grad = ctx.createLinearGradient(box.x, box.y, box.x + box.w, box.y + box.h);
  grad.addColorStop(0, pal.trackA);
  grad.addColorStop(1, pal.trackB);
  if (pal.casing) {
    // cartographic: crisp casing, then a flat solid route — no glow
    trace();
    ctx.strokeStyle = pal.casing;
    ctx.lineWidth = weight * 2.1;
    ctx.stroke();
    trace();
    ctx.strokeStyle = grad;
    ctx.lineWidth = weight;
    ctx.stroke();
  } else {
    // carved shadow, glow, then a bright core
    trace();
    ctx.strokeStyle = `rgba(${pal.bgRgb}, 0.7)`;
    ctx.lineWidth = weight * 2.2;
    ctx.stroke();
    trace();
    ctx.shadowColor = pal.trackA;
    ctx.shadowBlur = weight * 3;
    ctx.strokeStyle = grad;
    ctx.lineWidth = weight;
    ctx.stroke();
    ctx.shadowBlur = 0;
    trace();
    ctx.strokeStyle = hexA("#FFFFFF", 0.55);
    ctx.lineWidth = Math.max(1.5, weight * 0.28);
    ctx.stroke();
  }

  const n = data.trackPoints.length;
  const idx = data.peakIndex != null && n > 1 ? Math.round((Math.min(Math.max(data.peakIndex, 0), n - 1) * (pts.length - 1)) / (n - 1)) : null;
  if (idx != null) {
    const p = pts[idx];
    ctx.beginPath();
    ctx.arc(p.x, p.y, weight * 1.9, 0, Math.PI * 2);
    ctx.fillStyle = hexA(pal.dot, 0.25);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, weight * 1.15, 0, Math.PI * 2);
    ctx.fillStyle = pal.dot;
    ctx.fill();
    ctx.lineWidth = weight * 0.45;
    ctx.strokeStyle = pal.casing ?? pal.bg0;
    ctx.stroke();
  }
  ctx.restore();
}

function glassPill(ctx: Ctx, x: number, y: number, w: number, h: number, pal: Palette) {
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = pal.pillFill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = pal.pillBorder;
  ctx.stroke();
}

/** Draws the top bar; returns its bottom edge. */
function drawTopBar(ctx: Ctx, data: ShareCardData, f: Rect, pad: number, pal: Palette, fonts: { sans: string; mono: string }) {
  const h = 76;
  const y = f.y + pad;
  // left: Gapr mark + wordmark
  ctx.font = `600 32px ${fonts.sans}`;
  setSpacing(ctx, 0);
  const word = "Gapr";
  const lw = 28 + 34 + 14 + ctx.measureText(word).width + 30;
  glassPill(ctx, f.x + pad, y, lw, h, pal);
  const mx = f.x + pad + 28;
  const my = y + (h - 34) / 2;
  ctx.save();
  ctx.translate(mx - 3, my - 3);
  ctx.scale(0.4, 0.4);
  ctx.lineJoin = "round";
  ctx.lineWidth = LOGO.stroke;
  for (const [shape, color] of [[LOGO.helmet, pal.mark], [LOGO.goggles, pal.ink]] as const) {
    const path = new Path2D(shape);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.fill(path);
    ctx.stroke(path);
  }
  ctx.restore();
  ctx.fillStyle = pal.ink;
  ctx.textBaseline = "middle";
  ctx.fillText(word, mx + 34 + 14, y + h / 2 + 1);

  // right: MON DD · RESORT
  ctx.font = `600 28px ${fonts.mono}`;
  setSpacing(ctx, 1);
  const date = prettyDate(data.localDate, { month: "short", day: "numeric" }).toUpperCase();
  const maxTextW = f.w - pad * 2 - lw - 24 - 52;
  const label = fit(ctx, `${date} · ${(data.resortName ?? "Backcountry").toUpperCase()}`, maxTextW);
  const rw = ctx.measureText(label).width + 52;
  glassPill(ctx, f.x + f.w - pad - rw, y, rw, h, pal);
  ctx.fillStyle = pal.ink;
  ctx.fillText(label, f.x + f.w - pad - rw + 26, y + h / 2 + 1);
  setSpacing(ctx, 0);
  return y + h;
}

/** Draws the bottom telemetry block anchored to the frame bottom; returns its top edge. */
function drawBottomBlock(
  ctx: Ctx,
  data: ShareCardData,
  f: Rect,
  pad: number,
  pal: Palette,
  fonts: { sans: string; mono: string },
  withCaption: boolean,
  avatar: HTMLImageElement | null = null,
) {
  const left = f.x + pad;
  const innerW = f.w - pad * 2;
  let y = f.y + f.h - pad;
  ctx.textBaseline = "alphabetic";

  // stat bar
  const backcountryUphill = data.kind === "backcountry" && data.uphillM > 0;
  const stats: { label: string; value: string; color: string }[] = [
    { label: "Top Speed", value: `${mph(data.maxSpeedMps)} mph`, color: pal.speed },
    { label: "Runs", value: String(data.runCount), color: pal.ink },
    backcountryUphill ? { label: "Uphill", value: `+${feet(data.uphillM)} ft`, color: pal.ink } : { label: "Distance", value: `${miles(data.distanceM)} mi`, color: pal.ink },
  ];
  const colW = innerW / 3;
  ctx.font = `600 46px ${fonts.mono}`;
  setSpacing(ctx, -1);
  stats.forEach((s, i) => {
    ctx.fillStyle = s.color;
    ctx.fillText(fit(ctx, s.value, colW - 16), left + i * colW, y);
  });
  y -= 46 + 14;
  ctx.font = `600 24px ${fonts.sans}`;
  setSpacing(ctx, 2.5);
  ctx.fillStyle = pal.labelInk;
  stats.forEach((s, i) => ctx.fillText(s.label.toUpperCase(), left + i * colW, y));
  y -= 24 + 30;
  ctx.fillStyle = hexA(pal.ink, 0.15);
  ctx.fillRect(left, y, innerW, 2);
  y -= 36;

  // optional 1-line caption
  const caption = withCaption ? truncateCaption(data.caption) : "";
  if (caption) {
    ctx.font = `italic 400 34px ${fonts.sans}`;
    setSpacing(ctx, 0);
    ctx.fillStyle = hexA(pal.ink, 0.92);
    ctx.fillText(fit(ctx, `“${caption}”`, innerW), left, y);
    y -= 34 + 30;
  }

  // vertical gain
  const vert = `+${feet(data.verticalM)}`;
  let size = 156;
  ctx.font = `800 ${size}px ${fonts.mono}`;
  setSpacing(ctx, -4);
  while (size > 80 && ctx.measureText(vert).width > innerW - 90) {
    size -= 8;
    ctx.font = `800 ${size}px ${fonts.mono}`;
  }
  ctx.fillStyle = pal.vert;
  // dark themes lift the big number off the art with a soft halo; paper stays razor-crisp
  ctx.shadowColor = `rgba(${pal.bgRgb}, 0.6)`;
  ctx.shadowBlur = pal.light ? 0 : 24;
  ctx.fillText(vert, left - 4, y);
  const vw = ctx.measureText(vert).width;
  ctx.shadowBlur = 0;
  ctx.font = `600 46px ${fonts.mono}`;
  setSpacing(ctx, 0);
  ctx.fillStyle = pal.ink;
  ctx.fillText("ft", left + vw + 16, y);
  y -= size * 0.8 + 22;
  ctx.font = `600 24px ${fonts.sans}`;
  setSpacing(ctx, 4);
  ctx.fillStyle = pal.ink;
  ctx.fillText("VERTICAL GAIN", left, y);
  y -= 24 + 40;

  // skier row: profile photo (or initial) disc + name + subtitle
  const disc = 72;
  const discY = y - disc;
  const cx = left + disc / 2;
  const cy = discY + disc / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, disc / 2, 0, Math.PI * 2);
  ctx.fillStyle = hexA(pal.mark, 0.18);
  ctx.fill();
  setSpacing(ctx, 0);
  if (avatar && avatar.naturalWidth > 0 && avatar.naturalHeight > 0) {
    // center-crop the photo square, then clip it to the disc
    const side = Math.min(avatar.naturalWidth, avatar.naturalHeight);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, disc / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(avatar, (avatar.naturalWidth - side) / 2, (avatar.naturalHeight - side) / 2, side, side, left, discY, disc, disc);
    ctx.restore();
  } else {
    ctx.font = `700 34px ${fonts.sans}`;
    ctx.fillStyle = pal.mark;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((data.skierName.trim()[0] ?? "G").toUpperCase(), cx, cy + 2);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
  ctx.beginPath();
  ctx.arc(cx, cy, disc / 2, 0, Math.PI * 2);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = hexA(pal.ink, 0.4);
  ctx.stroke();
  const tx = left + disc + 22;
  ctx.font = `600 40px ${fonts.sans}`;
  ctx.fillStyle = pal.ink;
  ctx.fillText(fit(ctx, data.skierName, innerW - disc - 22), tx, discY + 34);
  ctx.font = `600 22px ${fonts.sans}`;
  setSpacing(ctx, 2.5);
  ctx.fillStyle = pal.labelInk;
  const subtitle = `${data.resortName ?? (data.uphillM > 0 ? "Backcountry tour" : "Backcountry")} · ${KIND_LABEL[data.kind] ?? "Resort"}`.toUpperCase();
  ctx.fillText(fit(ctx, subtitle, innerW - disc - 22), tx, discY + 68);
  setSpacing(ctx, 0);
  return discY;
}

/** Renders the share card and resolves with a PNG blob. Browser only. */
export async function renderShareCardBlob(options: ShareCardOptions): Promise<Blob> {
  const { width, height } = SHARE_CARD_SIZE[options.format];
  const pal = SHARE_CARD_PALETTES[options.theme] ?? SHARE_CARD_PALETTES.obsidian;
  const fonts = options.fonts ?? pageFonts();
  const [photo, avatar] = await Promise.all([options.photoId ? loadPhoto(options.photoId) : null, loadAvatar(options.avatarUrl)]);
  if (typeof document !== "undefined" && document.fonts) {
    await Promise.all([document.fonts.load(`800 100px ${fonts.mono}`), document.fonts.load(`600 40px ${fonts.sans}`), document.fonts.load(`italic 400 34px ${fonts.sans}`)]).catch(() => {});
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  const sticker = options.format === "sticker";
  // feed/story fill the canvas; the sticker is a rounded translucent badge with a transparent margin
  const inset = sticker ? 60 : 0;
  const frame: Rect = { x: inset, y: inset, w: width - inset * 2, h: height - inset * 2 };
  const radius = sticker ? 64 : 0;
  const pad = sticker ? 52 : options.format === "story" ? 72 : 60;

  ctx.save();
  if (sticker) {
    ctx.shadowColor = pal.light ? "rgba(0, 0, 0, 0.28)" : "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 12;
    roundRect(ctx, frame.x, frame.y, frame.w, frame.h, radius);
    ctx.fillStyle = pal.stickerFill;
    ctx.fill();
    ctx.shadowColor = "transparent";
  }
  roundRect(ctx, frame.x, frame.y, frame.w, frame.h, radius);
  ctx.clip();
  if (photo) drawPhotoBackground(ctx, frame, photo, pal);
  else drawTelemetryBackground(ctx, frame, pal, sticker ? pal.stickerBgAlpha : 1);

  const paperFooter = !!photo && pal.photoFooter === "paper";
  if (paperFooter) {
    // measure the bottom block with an invisible pass so the paper strip can sit underneath it
    ctx.save();
    ctx.globalAlpha = 0;
    const measuredTop = drawBottomBlock(ctx, options, frame, pad, pal, fonts, !sticker, avatar);
    ctx.restore();
    drawPaperStrip(ctx, frame, pad, measuredTop, pal);
  }

  const topBottom = drawTopBar(ctx, options, frame, pad, pal, fonts);
  const blockTop = drawBottomBlock(ctx, options, frame, pad, pal, fonts, !sticker, avatar);

  if (photo) {
    const s = sticker ? 200 : 260;
    const box: Rect = { x: frame.x + frame.w - pad - s, y: topBottom + 36, w: s, h: s };
    if (paperFooter) drawPaperPanel(ctx, { x: box.x - 14, y: box.y - 14, w: box.w + 28, h: box.h + 28 }, 22, pal); // inset map card
    drawTrack(ctx, options, box, pal, sticker ? 5 : 6);
  } else {
    const gapTop = topBottom + 40;
    const gapH = blockTop - 48 - gapTop;
    if (gapH > 120) drawTrack(ctx, options, { x: frame.x + pad, y: gapTop, w: frame.w - pad * 2, h: gapH }, pal, sticker ? 7 : 10);
  }
  ctx.restore();

  if (sticker) {
    roundRect(ctx, frame.x + 1, frame.y + 1, frame.w - 2, frame.h - 2, radius);
    ctx.lineWidth = 2;
    ctx.strokeStyle = pal.stickerBorder;
    ctx.stroke();
  }

  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG export failed"))), "image/png"));
}
