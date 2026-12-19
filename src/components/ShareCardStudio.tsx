"use client";

import { Check, Copy, Download, ImageDown, Loader2, Mountain, Share, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { renderShareCardBlob, type ShareCardData, type ShareCardFormat, type ShareCardTheme } from "@/lib/shareCardCanvas";

const FORMATS: { id: ShareCardFormat; label: string; aspect: string }[] = [
  { id: "feed", label: "4:5 Feed", aspect: "aspect-[4/5]" },
  { id: "story", label: "9:16 Story", aspect: "aspect-[9/16]" },
  { id: "sticker", label: "Sticker", aspect: "aspect-square" },
];
const THEMES: { id: ShareCardTheme; label: string; swatch: string }[] = [
  { id: "obsidian", label: "Obsidian Night", swatch: "linear-gradient(135deg, #090B10, #101A2C 60%, #5CC8FF)" },
  { id: "alpenglow", label: "Alpenglow Sunset", swatch: "linear-gradient(135deg, #151120, #2A1829 60%, #FF7A59)" },
  { id: "paper", label: "Swiss Paper", swatch: "linear-gradient(135deg, #F6F5F1, #EAE7DF 55%, #E2482B 56%)" },
];

const chip = (active: boolean) =>
  `rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
    active ? "border-accent bg-accent-dim text-accent" : "border-line bg-raised text-ink hover:bg-hover"
  }`;

export interface ShareCardStudioProps extends ShareCardData {
  photoIds: string[];
}

export function ShareCardStudio({ photoIds, ...data }: ShareCardStudioProps) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ShareCardFormat>("feed");
  const [theme, setTheme] = useState<ShareCardTheme>("obsidian");
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [card, setCard] = useState<{ key: string; blob: Blob; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [canShareFiles, setCanShareFiles] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // a stable value key, so a parent re-render with equal props doesn't re-render the PNG
  const dataJson = JSON.stringify(data);
  const renderKey = `${format}:${theme}:${photoId ?? ""}:${dataJson}`;
  const rendering = open && !error && card?.key !== renderKey;

  const slugOrDate = `${(data.resortName ?? "backcountry").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${data.localDate}`;
  const filename = `gapr-${slugOrDate}-${format}.png`;

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function openStudio() {
    setError(null);
    const active = document.documentElement.dataset.theme;
    setTheme(active === "alpenglow" || active === "paper" ? active : "obsidian");
    setOpen(true);
  }

  // Escape to close, lock page scroll, focus the dialog
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // re-render the PNG whenever an option changes
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    renderShareCardBlob({ ...(JSON.parse(dataJson) as ShareCardData), format, theme, photoId })
      .then((blob) => {
        if (cancelled) return;
        setError(null);
        setCard({ key: renderKey, blob, url: URL.createObjectURL(blob) });
        try {
          setCanShareFiles(!!navigator.canShare?.({ files: [new File([blob], "gapr.png", { type: "image/png" })] }));
        } catch {
          setCanShareFiles(false);
        }
      })
      .catch(() => !cancelled && setError("Couldn't render the card. Try another background."));
    return () => {
      cancelled = true;
    };
  }, [open, format, theme, photoId, dataJson, renderKey]);

  // release each object URL once it's replaced (or on unmount)
  useEffect(() => () => void (card && URL.revokeObjectURL(card.url)), [card]);

  function flash(msg: string) {
    setNotice(msg);
    setTimeout(() => setNotice((n) => (n === msg ? null : n)), 1600);
  }

  function download() {
    if (!card) return;
    const a = document.createElement("a");
    a.href = card.url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    flash("Saved!");
  }

  async function copy() {
    if (!card) return;
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return download();
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": card.blob })]);
      flash("Copied!");
    } catch {
      download();
    }
  }

  async function share() {
    if (!card) return;
    const file = new File([card.blob], filename, { type: "image/png" });
    try {
      await navigator.share({ files: [file], title: `${data.skierName} on Gapr` });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") download();
    }
  }

  const aspect = FORMATS.find((f) => f.id === format)!.aspect;

  return (
    <>
      <button ref={triggerRef} type="button" onClick={openStudio} className="btn-ghost" aria-haspopup="dialog" title="Make a shareable image card of this day">
        <ImageDown size={14} aria-hidden /> Share card
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4" onClick={close}>
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            className="card flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-b-none outline-none sm:rounded-b-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
              <h2 id={titleId} className="text-base font-semibold text-ink">
                1-Tap Share Card
              </h2>
              <button type="button" onClick={close} aria-label="Close share card" className="rounded-full p-1.5 text-ink-soft hover:bg-hover hover:text-ink">
                <X size={18} />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-12">
              {/* Preview */}
              <section className="flex items-center justify-center rounded-xl border border-line bg-bg p-4 md:col-span-7" aria-live="polite">
                <div className={`relative w-full ${format === "story" ? "max-w-[15rem] sm:max-w-[17rem]" : "max-w-sm"} ${aspect}`}>
                  {card && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={card.url}
                      alt={`Share card preview (${format})`}
                      className={`h-full w-full rounded-xl object-contain transition-opacity duration-200 ${rendering ? "opacity-60" : "opacity-100"} ${format === "sticker" ? "" : "border border-line-strong"}`}
                    />
                  )}
                  {rendering && (
                    <div className="absolute inset-0 overflow-hidden rounded-xl">
                      <div className="h-full w-full animate-pulse bg-gradient-to-br from-raised/60 via-hover/40 to-raised/60" />
                      <Loader2 size={22} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-spin text-accent" aria-label="Rendering" />
                    </div>
                  )}
                  {error && !rendering && <p className="absolute inset-x-0 bottom-2 text-center text-xs text-bad">{error}</p>}
                </div>
              </section>

              {/* Controls */}
              <aside className="flex flex-col gap-5 md:col-span-5">
                {photoIds.length > 0 && (
                  <fieldset className="space-y-2">
                    <legend className="label mb-2">Background</legend>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" aria-pressed={photoId === null} onClick={() => setPhotoId(null)} className={`${chip(photoId === null)} inline-flex h-14 items-center gap-1.5`}>
                        <Mountain size={14} aria-hidden /> Telemetry
                      </button>
                      {photoIds.map((id, i) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={photoId === id}
                          aria-label={`Photo ${i + 1}`}
                          onClick={() => setPhotoId(id)}
                          className={`h-14 w-14 overflow-hidden rounded-lg border-2 transition-colors ${photoId === id ? "border-accent" : "border-line hover:border-line-strong"}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/photos/${id}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}

                <fieldset>
                  <legend className="label mb-2">Format</legend>
                  <div className="grid grid-cols-3 gap-2">
                    {FORMATS.map((f) => (
                      <button key={f.id} type="button" aria-pressed={format === f.id} onClick={() => setFormat(f.id)} className={chip(format === f.id)}>
                        {f.label}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="label mb-2">Palette</legend>
                  <div className="grid grid-cols-3 gap-2">
                    {THEMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={theme === t.id}
                        onClick={() => setTheme(t.id)}
                        className={`${chip(theme === t.id)} inline-flex flex-col items-center justify-center gap-1.5 text-center leading-tight`}
                      >
                        <span className="h-5 w-5 shrink-0 rounded-full border border-line-strong" style={{ background: t.swatch }} aria-hidden />
                        {t.label}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <div className="mt-auto flex flex-col gap-2 border-t border-line pt-4">
                  {canShareFiles && (
                    <button type="button" onClick={() => void share()} disabled={!card || rendering} className="btn-primary w-full justify-center py-2.5">
                      <Share size={15} aria-hidden /> Share Image
                    </button>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void copy()}
                      disabled={!card || rendering}
                      className={`${canShareFiles ? "btn-ghost" : "btn-primary"} w-full justify-center py-2.5`}
                    >
                      {notice === "Copied!" ? <Check size={15} className="text-good" aria-hidden /> : <Copy size={15} aria-hidden />}
                      {notice === "Copied!" ? "Copied!" : "Copy Image"}
                    </button>
                    <button type="button" onClick={download} disabled={!card || rendering} className="btn-ghost w-full justify-center py-2.5">
                      {notice === "Saved!" ? <Check size={15} className="text-good" aria-hidden /> : <Download size={15} aria-hidden />}
                      {notice === "Saved!" ? "Saved!" : "Save PNG"}
                    </button>
                  </div>
                  <p className="text-center text-[11px] text-ink-faint">
                    {format === "sticker" ? "Transparent PNG — paste it over a Story photo." : `${filename}`}
                  </p>
                </div>
              </aside>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
