/**
 * 1-tap share card renderer: draws a day's telemetry onto an HTML5 <canvas> and exports a PNG.
 * Client-only at call time (renderShareCardBlob touches `document`), but importing this module is
 * side-effect free so the pure geometry helpers can be unit tested in Node.
 */
import { feet, miles, mph, prettyDate } from "@/lib/format";

export type ShareCardFormat = "feed" | "story" | "sticker";
export type ShareCardTheme = "obsidian" | "alpenglow";

export const SHARE_CARD_SIZE: Record<ShareCardFormat, { width: number; height: number }> = {
  feed: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
  sticker: { width: 1080, height: 1080 },
};

export interface ShareCardData {
  skierName: string;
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

interface Palette {
  bg0: string;
  bg1: string;
  /** "r g b" of bg0, for translucent fills */
  bgRgb: string;
  ink: string;
  inkSoft: string;
  mark: string;
  trackA: string;
  trackB: string;
  dot: string;
  vert: string;
  speed: string;
}

const PALETTES: Record<ShareCardTheme, Palette> = {
  obsidian: {
    bg0: "#090B10",
    bg1: "#101A2C",
    bgRgb: "9, 11, 16",
    ink: "#E8EDF5",
    inkSoft: "#8B95A8",
    mark: "#5CC8FF",
    trackA: "#5CC8FF",
    trackB: "#34D399",
    dot: "#FF7A59",
    vert: "#34D399",
    speed: "#FF7A59",
  },
  alpenglow: {
    bg0: "#151120",
    bg1: "#2A1829",
    bgRgb: "21, 17, 32",
    ink: "#E7DFF5",
    inkSoft: "#DFC0B8",
    mark: "#FF7A59",
    trackA: "#7BD0FF",
    trackB: "#FFC640",
    dot: "#FF7A59",
    vert: "#FF7A59",
    speed: "#FFC640",
  },
};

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

function loadPhoto(photoId: string): Promise<HTMLImageElement> {
  let p = photoCache.get(photoId);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load photo"));
      img.src = `/api/photos/${encodeURIComponent(photoId)}`;
    });
    p.catch(() => photoCache.delete(photoId));
    photoCache.set(photoId, p);
  }
  return p;
}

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
  glow.addColorStop(0, hexA(pal.trackA, 0.14));
  glow.addColorStop(1, hexA(pal.trackA, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(f.x, f.y, f.w, f.h);

  // subtle topographic contours (deterministic, so the preview doesn't flicker)
  ctx.save();
  ctx.strokeStyle = hexA(pal.ink, 0.05);
  ctx.lineWidth = 2;
  const gap = 46;
  for (let k = 0, y0 = f.y + 40; y0 < f.y + f.h + 80; k++, y0 += gap) {
    ctx.beginPath();
    for (let x = f.x; x <= f.x + f.w + 8; x += 8) {
      const t = (x - f.x) / f.w;
      const y = y0 + 34 * Math.sin(t * 5.2 + k * 0.55) + 18 * Math.sin(t * 11.7 - k * 0.9) + 60 * Math.exp(-((t - 0.62) ** 2) / 0.03) * Math.cos(k * 0.35);
      if (x === f.x) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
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
    ctx.strokeStyle = pal.bg0;
    ctx.stroke();
  }
  ctx.restore();
}

function glassPill(ctx: Ctx, x: number, y: number, w: number, h: number, pal: Palette) {
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = `rgba(${pal.bgRgb}, 0.85)`;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = hexA(pal.ink, 0.15);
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
  const s = 34 / 24;
  ctx.save();
  ctx.translate(mx, my);
  ctx.scale(s, s);
  ctx.beginPath(); // M3 19L10.5 5L15 13L17.5 9.5L21 19H3Z
  ctx.moveTo(3, 19);
  ctx.lineTo(10.5, 5);
  ctx.lineTo(15, 13);
  ctx.lineTo(17.5, 9.5);
  ctx.lineTo(21, 19);
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = pal.mark;
  ctx.stroke();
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
function drawBottomBlock(ctx: Ctx, data: ShareCardData, f: Rect, pad: number, pal: Palette, fonts: { sans: string; mono: string }, withCaption: boolean) {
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
  ctx.fillStyle = hexA(pal.ink, 0.9);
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
  ctx.shadowColor = `rgba(${pal.bgRgb}, 0.6)`;
  ctx.shadowBlur = 24;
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

  // skier row: initial disc + name + subtitle
  const disc = 72;
  const discY = y - disc;
  ctx.beginPath();
  ctx.arc(left + disc / 2, discY + disc / 2, disc / 2, 0, Math.PI * 2);
  ctx.fillStyle = hexA(pal.mark, 0.18);
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = hexA(pal.ink, 0.4);
  ctx.stroke();
  ctx.font = `700 34px ${fonts.sans}`;
  setSpacing(ctx, 0);
  ctx.fillStyle = pal.mark;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText((data.skierName.trim()[0] ?? "G").toUpperCase(), left + disc / 2, discY + disc / 2 + 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const tx = left + disc + 22;
  ctx.font = `600 40px ${fonts.sans}`;
  ctx.fillStyle = pal.ink;
  ctx.fillText(fit(ctx, data.skierName, innerW - disc - 22), tx, discY + 34);
  ctx.font = `600 22px ${fonts.sans}`;
  setSpacing(ctx, 2.5);
  ctx.fillStyle = hexA(pal.ink, 0.85);
  const subtitle = `${data.resortName ?? (data.uphillM > 0 ? "Backcountry tour" : "Backcountry")} · ${KIND_LABEL[data.kind] ?? "Resort"}`.toUpperCase();
  ctx.fillText(fit(ctx, subtitle, innerW - disc - 22), tx, discY + 68);
  setSpacing(ctx, 0);
  return discY;
}

/** Renders the share card and resolves with a PNG blob. Browser only. */
export async function renderShareCardBlob(options: ShareCardOptions): Promise<Blob> {
  const { width, height } = SHARE_CARD_SIZE[options.format];
  const pal = PALETTES[options.theme];
  const fonts = options.fonts ?? pageFonts();
  const photo = options.photoId ? await loadPhoto(options.photoId) : null;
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
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 12;
    roundRect(ctx, frame.x, frame.y, frame.w, frame.h, radius);
    ctx.fillStyle = `rgba(${pal.bgRgb}, 0.55)`;
    ctx.fill();
    ctx.shadowColor = "transparent";
  }
  roundRect(ctx, frame.x, frame.y, frame.w, frame.h, radius);
  ctx.clip();
  if (photo) drawPhotoBackground(ctx, frame, photo, pal);
  else drawTelemetryBackground(ctx, frame, pal, sticker ? 0.82 : 1);

  const topBottom = drawTopBar(ctx, options, frame, pad, pal, fonts);
  const blockTop = drawBottomBlock(ctx, options, frame, pad, pal, fonts, !sticker);

  if (photo) {
    const s = sticker ? 200 : 260;
    drawTrack(ctx, options, { x: frame.x + frame.w - pad - s, y: topBottom + 36, w: s, h: s }, pal, sticker ? 5 : 6);
  } else {
    const gapTop = topBottom + 40;
    const gapH = blockTop - 48 - gapTop;
    if (gapH > 120) drawTrack(ctx, options, { x: frame.x + pad, y: gapTop, w: frame.w - pad * 2, h: gapH }, pal, sticker ? 7 : 10);
  }
  ctx.restore();

  if (sticker) {
    roundRect(ctx, frame.x + 1, frame.y + 1, frame.w - 2, frame.h - 2, radius);
    ctx.lineWidth = 2;
    ctx.strokeStyle = hexA(pal.ink, 0.18);
    ctx.stroke();
  }

  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG export failed"))), "image/png"));
}
