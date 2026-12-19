"use client";

import { Box, Check, Download, FileCode2, Loader2, Printer, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { buildPosterSvg, POSTER_PALETTES, renderPosterPng, type PosterStyle } from "@/lib/keepsakes/poster";
import { buildMountainPlaqueStl } from "@/lib/keepsakes/stl";
import { mountainUrl } from "@/lib/mountain/source";
import type { MountainData } from "@/lib/mountain/types";

export interface KeepsakeStudioProps {
  dayId: string;
  slug: string | null;
  skierName: string;
  skierEmail?: string | null;
  resortName: string | null;
  localDate: string;
  verticalM: number;
  uphillM: number;
  distanceM: number;
  maxSpeedMps: number;
  runCount: number;
  peakEleM: number;
  trackPoints: [number, number][];
  segments?: { kind: string; coords: [number, number][] }[];
  watermarkFree?: boolean;
}

const STYLES: PosterStyle[] = ["paper", "blueprint", "obsidian"];

export function KeepsakeStudio(props: KeepsakeStudioProps) {
  const { dayId, slug, resortName, localDate, watermarkFree = false } = props;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"poster" | "stl">("poster");
  const [style, setStyle] = useState<PosterStyle>("paper");
  const [sizeMm, setSizeMm] = useState<100 | 160>(160);
  const [embossTrack, setEmbossTrack] = useState(true);
  const [mountain, setMountain] = useState<MountainData | null>(null);
  const [mountainFailed, setMountainFailed] = useState(false);
  const [exporting, setExporting] = useState(false);
  const loadingMountain = open && !!slug && !mountain && !mountainFailed;
  const [exportError, setExportError] = useState<string | null>(null);

  // Reservation form state
  const [reserveOpen, setReserveOpen] = useState(false);
  const [reserveEmail, setReserveEmail] = useState(props.skierEmail ?? "");
  const [reserveBusy, setReserveBusy] = useState(false);
  const [reserveDone, setReserveDone] = useState<string | null>(null);
  const [reserveErr, setReserveErr] = useState<string | null>(null);

  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || !slug || mountain || mountainFailed) return;
    let disposed = false;
    fetch(mountainUrl(slug))
      .then((r) => (r.ok ? (r.json() as Promise<MountainData>) : null))
      .then((d) => {
        if (disposed) return;
        if (d) setMountain(d);
        else setMountainFailed(true);
      })
      .catch(() => {
        if (!disposed) setMountainFailed(true);
      });
    return () => {
      disposed = true;
    };
  }, [open, slug, mountain, mountainFailed]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  const svg = useMemo(() => {
    if (!open || tab !== "poster") return "";
    return buildPosterSvg({
      resortName: props.resortName,
      localDate: props.localDate,
      skierName: props.skierName,
      verticalM: props.verticalM,
      uphillM: props.uphillM,
      distanceM: props.distanceM,
      maxSpeedMps: props.maxSpeedMps,
      runCount: props.runCount,
      peakEleM: props.peakEleM,
      trackPoints: props.trackPoints,
      segments: props.segments,
      mountain,
      style,
      showWatermark: !watermarkFree,
    });
  }, [open, tab, props, mountain, style, watermarkFree]);

  const previewUrl = useMemo(() => {
    if (!svg || typeof URL === "undefined" || typeof Blob === "undefined") return null;
    return URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  }, [svg]);
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const stlMeta = useMemo(() => {
    if (!open || tab !== "stl" || !mountain) return null;
    const maxCells = sizeMm === 100 ? 85 : 110;
    const reliefMm = sizeMm === 100 ? 18 : 26;
    const baseMm = sizeMm === 100 ? 5 : 6;
    return buildMountainPlaqueStl(mountain, props.trackPoints, { sizeMm, baseMm, reliefMm, maxCells, embossTrack });
  }, [open, tab, mountain, props.trackPoints, sizeMm, embossTrack]);

  const fileBase = `gapr-${(resortName ?? "backcountry").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${localDate}`;

  function downloadBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function onDownloadPng() {
    if (!svg) return;
    setExporting(true);
    setExportError(null);
    try {
      const blob = await renderPosterPng(svg, 2400, 3200);
      downloadBlob(blob, `${fileBase}-${style}-poster.png`);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "PNG export failed.");
    } finally {
      setExporting(false);
    }
  }

  function onDownloadSvg() {
    if (!svg) return;
    downloadBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), `${fileBase}-${style}-poster.svg`);
  }

  function onDownloadStl() {
    if (!stlMeta) return;
    downloadBlob(new Blob([stlMeta.buffer], { type: "model/stl" }), `${fileBase}-${sizeMm}mm.stl`);
  }

  async function onReserve(e: React.FormEvent, kind: "poster" | "plaque") {
    e.preventDefault();
    setReserveBusy(true);
    setReserveErr(null);
    setReserveDone(null);
    const notes =
      kind === "poster"
        ? `Style: ${style} · ${resortName ?? "Backcountry"} (${localDate})`
        : `Size: ${sizeMm}mm · Emboss: ${embossTrack ? "yes" : "no"} · ${resortName ?? slug ?? "unknown"} (${localDate})`;
    const res = await fetch("/api/billing/interest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, email: reserveEmail.trim(), dayId, notes }),
    });
    setReserveBusy(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setReserveErr(data.error ?? "Couldn't save reservation.");
      return;
    }
    setReserveDone(kind === "poster" ? "Reserved! We'll email you when framed Topo Prints open." : "Reserved! We'll email you when multi-color 3D Plaques open.");
    setReserveOpen(false);
  }

  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)} className="btn-ghost">
        <Printer size={14} aria-hidden /> Keepsake
      </button>

      {open && (
        <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            className="fixed inset-0 bg-black/65"
            aria-label="Close keepsake studio"
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus();
            }}
          />
          <div className="relative z-10 flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-2xl">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
              <div>
                <h2 id={titleId} className="text-base font-semibold tracking-tight text-ink">
                  Print &amp; 3D Keepsake Studio
                </h2>
                <p className="text-xs text-ink-soft">Free vector &amp; .STL downloads — optional framed prints &amp; 3D plaques help keep Gapr ad-free.</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:bg-hover hover:text-ink"
              >
                <X size={16} aria-hidden />
              </button>
            </header>

            <div className="flex gap-1 border-b border-line bg-raised px-5 py-2" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "poster"}
                onClick={() => {
                  setTab("poster");
                  setReserveOpen(false);
                  setReserveDone(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${tab === "poster" ? "bg-surface text-ink shadow-sm" : "text-ink-soft hover:text-ink"}`}
              >
                <Printer size={13} aria-hidden /> Swiss Topo Poster
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "stl"}
                onClick={() => {
                  setTab("stl");
                  setReserveOpen(false);
                  setReserveDone(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${tab === "stl" ? "bg-surface text-ink shadow-sm" : "text-ink-soft hover:text-ink"}`}
              >
                <Box size={13} aria-hidden /> 3D Plaque (.STL)
              </button>
            </div>

            <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto p-5 md:grid-cols-[1fr_280px]">
              {/* Left preview */}
              <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-raised p-4">
                {tab === "poster" ? (
                  previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewUrl} alt="Swiss Topo Poster preview" className="max-h-[60dvh] w-auto rounded-lg border border-line-strong shadow-xl" />
                  ) : (
                    <Loader2 className="animate-spin text-ink-soft" aria-hidden />
                  )
                ) : !slug ? (
                  <div className="max-w-xs space-y-2 py-12 text-center text-sm text-ink-soft">
                    <Box size={32} className="mx-auto text-ink-faint" aria-hidden />
                    <p className="font-medium text-ink">3D plaques need a mapped resort</p>
                    <p className="text-xs">You can still download a Swiss Topo Poster for this backcountry day. Custom backcountry DEM plaques are on the roadmap.</p>
                  </div>
                ) : loadingMountain || !stlMeta ? (
                  <div className="flex flex-col items-center gap-2 py-12 text-xs text-ink-soft">
                    <Loader2 size={24} className="animate-spin text-accent" aria-hidden />
                    <span>Building watertight 3D mesh…</span>
                  </div>
                ) : (
                  <div className="w-full max-w-sm space-y-4 py-6 text-center">
                    <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-2xl border border-accent/30 bg-accent/10 text-accent">
                      <Box size={44} strokeWidth={1.5} aria-hidden />
                    </div>
                    <div className="space-y-1">
                      <div className="text-base font-semibold text-ink">{mountain?.name ?? resortName}</div>
                      <p className="text-xs text-ink-soft">Watertight closed-solid binary STL, ready to drop straight into Bambu Studio, PrusaSlicer, or Cura.</p>
                    </div>
                    <dl className="num grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-3 text-left text-xs">
                      <div>
                        <dt className="text-ink-faint">Footprint</dt>
                        <dd className="font-semibold text-ink">
                          {stlMeta.widthMm} × {stlMeta.depthMm} mm
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-faint">Height</dt>
                        <dd className="font-semibold text-ink">{stlMeta.heightMm} mm</dd>
                      </div>
                      <div>
                        <dt className="text-ink-faint">Triangles</dt>
                        <dd className="font-semibold text-ink">{stlMeta.triangles.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-faint">File size</dt>
                        <dd className="font-semibold text-ink">{(stlMeta.buffer.byteLength / 1024 / 1024).toFixed(2)} MB</dd>
                      </div>
                    </dl>
                  </div>
                )}
              </div>

              {/* Right controls */}
              <div className="flex flex-col gap-4">
                {tab === "poster" ? (
                  <>
                    <div className="space-y-2">
                      <span className="label">Print Edition</span>
                      <div className="grid gap-2">
                        {STYLES.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setStyle(s)}
                            aria-pressed={style === s}
                            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-medium ${style === s ? "border-accent bg-accent-dim text-ink" : "border-line bg-raised text-ink-soft hover:text-ink"}`}
                          >
                            <span
                              className="h-5 w-5 shrink-0 rounded-full border border-line-strong"
                              style={{ background: `linear-gradient(135deg, ${POSTER_PALETTES[s].paper} 50%, ${POSTER_PALETTES[s].track} 50%)` }}
                              aria-hidden
                            />
                            {POSTER_PALETTES[s].label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {loadingMountain && (
                      <p className="flex items-center gap-1.5 text-xs text-ink-faint">
                        <Loader2 size={12} className="animate-spin" aria-hidden /> Loading resort contours…
                      </p>
                    )}
                    <div className="space-y-2">
                      <button type="button" onClick={() => void onDownloadPng()} disabled={exporting || !svg} className="btn-primary w-full justify-center text-xs">
                        {exporting ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Download size={13} aria-hidden />}
                        {exporting ? "Rendering PNG…" : "Download Print PNG (2400×3200)"}
                      </button>
                      <button type="button" onClick={onDownloadSvg} disabled={!svg} className="btn-ghost w-full justify-center text-xs">
                        <FileCode2 size={13} aria-hidden /> Download Vector SVG
                      </button>
                      {exportError && <p className="text-xs text-bad">{exportError}</p>}
                    </div>
                    <div className="mt-auto space-y-2 border-t border-line pt-4">
                      <div className="text-xs font-medium text-ink">Framed Museum Print · $45</div>
                      <p className="text-[11px] text-ink-soft">18×24&quot; archival matte stock shipped globally via print-on-demand (0% app-store tax).</p>
                      {reserveDone ? (
                        <p className="flex items-center gap-1.5 rounded-lg border border-good/30 bg-good/10 px-2.5 py-2 text-xs text-good">
                          <Check size={13} aria-hidden /> {reserveDone}
                        </p>
                      ) : reserveOpen ? (
                        <form onSubmit={(e) => void onReserve(e, "poster")} className="space-y-2">
                          <input
                            type="email"
                            required
                            value={reserveEmail}
                            onChange={(e) => setReserveEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="input py-1.5! text-xs!"
                          />
                          <button type="submit" disabled={reserveBusy} className="btn-primary w-full justify-center text-xs">
                            {reserveBusy ? "Saving…" : "Notify me when prints open"}
                          </button>
                          {reserveErr && <p className="text-xs text-bad">{reserveErr}</p>}
                        </form>
                      ) : (
                        <button type="button" onClick={() => setReserveOpen(true)} className="btn-ghost w-full justify-center text-xs">
                          Reserve Framed Print
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-2">
                      <span className="label">Plaque Size</span>
                      <div className="grid grid-cols-2 gap-2">
                        {([100, 160] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setSizeMm(sz)}
                            aria-pressed={sizeMm === sz}
                            className={`rounded-xl border px-3 py-2 text-xs font-medium ${sizeMm === sz ? "border-accent bg-accent-dim text-ink" : "border-line bg-raised text-ink-soft"}`}
                          >
                            {sz === 100 ? "100mm Mini" : "160mm Desk"}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="flex items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2.5 text-xs text-ink">
                      <input type="checkbox" checked={embossTrack} onChange={(e) => setEmbossTrack(e.target.checked)} />
                      Emboss my ski runs (+1.2 mm ridge)
                    </label>
                    <button type="button" onClick={onDownloadStl} disabled={!stlMeta} className="btn-primary w-full justify-center text-xs">
                      <Download size={13} aria-hidden /> Download .STL (Free)
                    </button>
                    <div className="mt-auto space-y-2 border-t border-line pt-4">
                      <div className="text-xs font-medium text-ink">Multi-Color Printed Plaque · $89–$189</div>
                      <p className="text-[11px] text-ink-soft">Don&apos;t own a 3D printer? Reserve a finished snow-white &amp; slate plaque with your runs highlighted in color.</p>
                      {reserveDone ? (
                        <p className="flex items-center gap-1.5 rounded-lg border border-good/30 bg-good/10 px-2.5 py-2 text-xs text-good">
                          <Check size={13} aria-hidden /> {reserveDone}
                        </p>
                      ) : reserveOpen ? (
                        <form onSubmit={(e) => void onReserve(e, "plaque")} className="space-y-2">
                          <input
                            type="email"
                            required
                            value={reserveEmail}
                            onChange={(e) => setReserveEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="input py-1.5! text-xs!"
                          />
                          <button type="submit" disabled={reserveBusy} className="btn-primary w-full justify-center text-xs">
                            {reserveBusy ? "Saving…" : "Notify me when plaques open"}
                          </button>
                          {reserveErr && <p className="text-xs text-bad">{reserveErr}</p>}
                        </form>
                      ) : (
                        <button type="button" onClick={() => setReserveOpen(true)} className="btn-ghost w-full justify-center text-xs">
                          Reserve Printed Plaque
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
