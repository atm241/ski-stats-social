"use client";

import { Camera, Check, Loader2, Pencil, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";

export interface DayPhotoItem {
  id: string;
  url: string;
  width?: number | null;
  height?: number | null;
}

const MAX_DIM = 1400;

/** Resizes & compresses any iPhone/camera photo in-browser to <=1400px JPEG (~150 KB). */
async function compressImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = url;
    });
    const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Compression failed"))), "image/jpeg", 0.82),
    );
    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function DayMediaBar({
  dayId,
  isMine,
  initialCaption,
  initialPhotos,
  maxPhotos = 3,
}: {
  dayId: string;
  isMine: boolean;
  initialCaption: string | null;
  initialPhotos: DayPhotoItem[];
  maxPhotos?: number;
}) {
  const [caption, setCaption] = useState(initialCaption ?? "");
  const [editing, setEditing] = useState(false);
  const [savingCaption, setSavingCaption] = useState(false);
  const [photos, setPhotos] = useState<DayPhotoItem[]>(initialPhotos);
  const [uploading, setUploading] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  if (!isMine && !caption && photos.length === 0) return null;

  async function saveCaption(next: string) {
    setSavingCaption(true);
    setError(null);
    const cleaned = next.trim().slice(0, 240);
    const res = await fetch(`/api/days/${dayId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caption: cleaned || null }),
    });
    setSavingCaption(false);
    if (!res.ok) {
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save note.");
      return;
    }
    setCaption(cleaned);
    setEditing(false);
  }

  async function onPickPhotos(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    try {
      const remaining = maxPhotos - photos.length;
      const toUpload = Array.from(files).slice(0, remaining);
      for (const f of toUpload) {
        const { blob, width, height } = await compressImage(f);
        const body = new FormData();
        body.append("file", new File([blob], "photo.jpg", { type: "image/jpeg" }));
        body.append("width", String(width));
        body.append("height", String(height));
        const res = await fetch(`/api/days/${dayId}/photos`, { method: "POST", body });
        const json = (await res.json().catch(() => ({}))) as DayPhotoItem & { error?: string };
        if (!res.ok) {
          setError(json.error ?? "Photo upload failed.");
          break;
        }
        setPhotos((prev) => [...prev, { id: json.id, url: json.url, width: json.width, height: json.height }]);
      }
    } catch {
      setError("Couldn't process that image.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function removePhoto(photoId: string) {
    const res = await fetch(`/api/days/${dayId}/photos/${photoId}`, { method: "DELETE" });
    if (res.ok) setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  }

  return (
    <section className="space-y-3">
      {/* 1-Line Caption + Owner Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {editing ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void saveCaption(caption);
            }}
          >
            <input
              autoFocus
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={240}
              placeholder="One-line note about today (e.g. Knee-deep in Jupiter Bowl all morning)…"
              className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink placeholder:text-ink-faint focus:border-accent pointer-coarse:min-h-11"
              aria-label="Note about this day"
            />
            <button type="submit" disabled={savingCaption} className="btn-primary py-1.5 text-xs">
              {savingCaption ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save
            </button>
            <button type="button" onClick={() => setEditing(false)} className="btn-ghost py-1.5 text-xs">
              Cancel
            </button>
          </form>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {caption ? (
              <p className="text-sm text-ink">{caption}</p>
            ) : isMine ? (
              <button type="button" onClick={() => setEditing(true)} className="tap inline-flex items-center gap-1.5 text-xs text-ink-soft hover:text-ink">
                <Pencil size={12} aria-hidden /> Add a 1-line note…
              </button>
            ) : null}
            {isMine && caption && (
              <button type="button" onClick={() => setEditing(true)} className="tap text-ink-faint hover:text-ink" aria-label="Edit note">
                <Pencil size={12} />
              </button>
            )}
          </div>
        )}

        {isMine && photos.length < maxPhotos && (
          <>
            <button type="button" disabled={uploading} onClick={() => inputRef.current?.click()} className="btn-ghost py-1 text-xs">
              {uploading ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} aria-hidden />}
              {uploading ? "Uploading…" : `Add photo (${photos.length}/${maxPhotos})`}
            </button>
            <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(e) => void onPickPhotos(e.target.files)} />
          </>
        )}
      </div>

      {error && <p className="text-xs text-bad">{error}</p>}

      {/* Compact Photo Strip */}
      {photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2.5 sm:max-w-2xl">
          {photos.map((p) => (
            <div key={p.id} className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-line bg-surface">
              <button type="button" onClick={() => setLightbox(p.url)} className="block h-full w-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="Ski day photo" loading="lazy" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105" />
              </button>
              {isMine && (
                <button
                  type="button"
                  onClick={() => void removePhoto(p.id)}
                  aria-label="Remove photo"
                  className="absolute top-1.5 right-1.5 rounded-full bg-bg/80 p-1 text-ink-soft opacity-90 backdrop-blur hover:text-bad"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close photo"
            className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
          >
            <X size={20} />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Ski day full photo" className="max-h-[88vh] max-w-[92vw] rounded-xl object-contain" />
        </div>
      )}
    </section>
  );
}
