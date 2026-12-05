"use client";

import { Check, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function TripEditor({ tripId, initialTitle, initialNotes }: { tripId: string; initialTitle: string; initialNotes: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(initialTitle);
  const [notes, setNotes] = useState(initialNotes ?? "");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/trips/${tripId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), notes: notes.trim() || null }),
      });
      if (res.ok) {
        setEditing(false);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="btn-ghost text-xs">
        <Pencil size={13} aria-hidden /> Edit trip
      </button>
    );
  }

  return (
    <form onSubmit={save} className="card mt-3 w-full max-w-lg space-y-3 p-4">
      <div>
        <label className="label mb-1 block">Trip name</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} className="input" required />
      </div>
      <div>
        <label className="label mb-1 block">Notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} placeholder="Best powder day, crew highlights…" className="input" />
      </div>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy || !title.trim()} className="btn-primary px-3! py-1.5! text-xs!">
          <Check size={13} aria-hidden /> Save
        </button>
        <button type="button" onClick={() => setEditing(false)} className="btn-ghost px-3! py-1.5! text-xs!">
          <X size={13} aria-hidden /> Cancel
        </button>
      </div>
    </form>
  );
}
