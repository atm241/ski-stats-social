"use client";

import { Camera, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { avatarUrlFor } from "@/lib/avatarUrl";

const AVATAR_PX = 256;
const SOFT_MAX_BYTES = 250 * 1024;

/** Decodes any camera/library photo in-browser, center-crops it square and encodes a 256×256 JPEG. */
async function compressAvatar(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error("Empty image");
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_PX;
    canvas.height = AVATAR_PX;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
    const encode = (quality: number) =>
      new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Compression failed"))), "image/jpeg", quality));
    const blob = await encode(0.86);
    return blob.size > SOFT_MAX_BYTES ? encode(0.72) : blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function AvatarUploader({ user }: { user: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null } }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() => avatarUrlFor(user));
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy("upload");
    try {
      const blob = await compressAvatar(file);
      const body = new FormData();
      body.append("file", new File([blob], "avatar.jpg", { type: "image/jpeg" }));
      const res = await fetch("/api/me/avatar", { method: "POST", body });
      const json = (await res.json().catch(() => ({}))) as { avatarUrl?: string; error?: string };
      if (!res.ok || !json.avatarUrl) {
        setError(json.error ?? "Upload failed.");
        return;
      }
      setAvatarUrl(json.avatarUrl);
      router.refresh();
    } catch {
      setError("Couldn't process that image.");
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function onRemove() {
    setError(null);
    setBusy("remove");
    try {
      const res = await fetch("/api/me/avatar", { method: "DELETE" });
      if (!res.ok) {
        setError("Couldn't remove photo.");
        return;
      }
      setAvatarUrl(null);
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <Avatar user={{ color: user.color, displayName: user.displayName, avatarUrl }} size={64} />
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => inputRef.current?.click()} disabled={!!busy} className="btn-primary py-1.5 text-xs">
            {busy === "upload" ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Camera size={12} aria-hidden />}
            {avatarUrl ? "Change photo" : "Upload photo"}
          </button>
          {avatarUrl && (
            <button type="button" onClick={() => void onRemove()} disabled={!!busy} className="btn-ghost py-1.5 text-xs">
              {busy === "remove" ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Trash2 size={12} aria-hidden />} Remove
            </button>
          )}
        </div>
        <p className="text-xs text-ink-faint">{error ? <span className="text-bad">{error}</span> : "Square-cropped to 256 × 256. Without a photo, your initials show."}</p>
        <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onPick(e.target.files?.[0])} />
      </div>
    </div>
  );
}
