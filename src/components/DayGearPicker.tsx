"use client";

import { Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function DayGearPicker({
  dayId,
  currentGearId,
  options,
}: {
  dayId: string;
  currentGearId: string | null;
  options: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [value, setValue] = useState(currentGearId ?? "");
  const [saving, setSaving] = useState(false);

  async function onChange(next: string) {
    setValue(next);
    setSaving(true);
    await fetch(`/api/days/${dayId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gearId: next || null }),
    });
    setSaving(false);
    router.refresh();
  }

  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
      <Wrench size={12} aria-hidden />
      <span>Gear</span>
      <select
        value={value}
        disabled={saving}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Gear used on this day"
        className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink"
      >
        <option value="">Unassigned</option>
        {options.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
    </label>
  );
}
