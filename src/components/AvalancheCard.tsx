"use client";

import { AlertTriangle, ExternalLink, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  assessTourAvalancheRisk,
  DANGER_META,
  type AvalancheBulletin,
  type DangerLevel,
} from "@/lib/avalancheShared";

/** The center's published regional rating and advice, plus its elevation-band ratings where it gives them. */
export function AvalancheCard({
  bulletin,
  tourCheck,
  compact = false,
}: {
  bulletin: AvalancheBulletin | null;
  /** Optional drawn 3D tour route telemetry for live risk cross-checking */
  tourCheck?: { aspect: string; maxPitchDeg: number; avyExposurePct: number } | null;
  compact?: boolean;
}) {
  if (!bulletin) {
    return (
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-xs text-ink-soft">
        <span className="inline-flex items-center gap-2">
          <ShieldAlert size={14} className="text-ink-faint" aria-hidden />
          No avalanche forecast found for this area. Check your local avalanche center before touring.
        </span>
      </div>
    );
  }

  const meta = DANGER_META[bulletin.dangerLevel];
  const risk = tourCheck ? assessTourAvalancheRisk(bulletin, tourCheck) : null;

  const bands = bulletin.elevationRatings && [
    { label: "Alpine", level: bulletin.elevationRatings.alpine },
    { label: "Treeline", level: bulletin.elevationRatings.treeline },
    { label: "Below treeline", level: bulletin.elevationRatings.belowTreeline },
  ];

  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide"
              style={{
                background: meta.color,
                color: meta.textColor,
                border: bulletin.dangerLevel === 5 ? "1px solid #ef4444" : undefined,
              }}
            >
              {bulletin.dangerLevel >= 1 ? `${bulletin.dangerLevel} · ${meta.label}` : meta.label}
            </span>
            <span className="text-sm font-semibold text-ink">{bulletin.zoneName}</span>
            <span className="text-xs text-ink-soft">· {bulletin.centerName}</span>
          </div>

          <p className="text-xs leading-relaxed text-ink-soft">{bulletin.travelAdvice}</p>

          {/* 5-step North American Public Avalanche Danger Scale bar */}
          <div className="flex items-center gap-1 pt-1">
            {([1, 2, 3, 4, 5] as DangerLevel[]).map((lvl) => {
              const active = bulletin.dangerLevel === lvl;
              const m = DANGER_META[lvl];
              return (
                <div
                  key={lvl}
                  className={`flex-1 rounded px-1.5 py-1 text-center text-[10px] font-semibold transition-opacity ${active ? "ring-2 ring-white/80" : "opacity-35"}`}
                  style={{ background: m.color, color: m.textColor }}
                >
                  {lvl} {!compact && <span className="hidden sm:inline">{m.label}</span>}
                </div>
              );
            })}
          </div>

          {risk && (
            <div
              className={`mt-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                risk.severity === "high"
                  ? "border-bad/40 bg-bad/10 text-bad"
                  : risk.severity === "caution"
                    ? "border-warn/40 bg-warn/10 text-warn"
                    : risk.severity === "low"
                      ? "border-good/30 bg-good/10 text-good"
                      : "border-line text-ink"
              }`}
            >
              {risk.severity === "high" || risk.severity === "caution" ? (
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
              ) : risk.severity === "low" ? (
                <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
              ) : (
                <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
              )}
              <div>
                <div className="font-semibold">{risk.headline}</div>
                <p className="mt-0.5 text-ink-soft">{risk.detail}</p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-ink-faint">
            <span>
              Source: {bulletin.sourceLabel ?? bulletin.centerName}.{" "}
              {bands
                ? "Danger also varies by slope direction."
                : "One rating for the whole region. Danger varies by elevation and slope direction."}{" "}
              Read the full bulletin before you go.
            </span>
            {bulletin.link && (
              <a href={bulletin.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                Official bulletin <ExternalLink size={11} aria-hidden />
              </a>
            )}
          </div>
        </div>

        {bands && (
          <dl className="w-full shrink-0 space-y-1 text-xs sm:w-52">
            {bands.map(({ label, level }) => {
              const m = DANGER_META[level];
              return (
                <div key={label} className="flex items-center justify-between gap-3">
                  <dt className="text-ink-soft">{label}</dt>
                  <dd className="rounded px-2 py-1 font-semibold" style={{ background: m.color, color: m.textColor }}>
                    {level >= 1 ? `${level} · ${m.label}` : m.label}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </div>
    </div>
  );
}
