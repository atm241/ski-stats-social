"use client";

import { AlertTriangle, ExternalLink, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  assessTourAvalancheRisk,
  COMPASS_8,
  DANGER_META,
  type AvalancheBulletin,
  type Compass8,
  type DangerLevel,
} from "@/lib/avalancheShared";

function wedgePath(cx: number, cy: number, rIn: number, rOut: number, startDeg: number, endDeg: number): string {
  const rad = (d: number) => ((d - 90) * Math.PI) / 180;
  const x1 = cx + rOut * Math.cos(rad(startDeg));
  const y1 = cy + rOut * Math.sin(rad(startDeg));
  const x2 = cx + rOut * Math.cos(rad(endDeg));
  const y2 = cy + rOut * Math.sin(rad(endDeg));
  const x3 = cx + rIn * Math.cos(rad(endDeg));
  const y3 = cy + rIn * Math.sin(rad(endDeg));
  const x4 = cx + rIn * Math.cos(rad(startDeg));
  const y4 = cy + rIn * Math.sin(rad(startDeg));
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x3.toFixed(1)} ${y3.toFixed(1)} A ${rIn} ${rIn} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`;
}

/** Interactive 3-Ring Aspect/Elevation Avalanche Danger Rose + official regional travel advice. */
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
          Outside USFS / National Avalanche Center map coverage (or offline) — check your local alpine avalanche service before touring.
        </span>
      </div>
    );
  }

  const meta = DANGER_META[bulletin.dangerLevel];
  const highlightAspect = tourCheck && COMPASS_8.includes(tourCheck.aspect as Compass8) ? (tourCheck.aspect as Compass8) : null;
  const risk = tourCheck ? assessTourAvalancheRisk(bulletin, tourCheck) : null;

  const rings: { key: "upper" | "middle" | "lower"; rIn: number; rOut: number; label: string }[] = [
    { key: "upper", rIn: 14, rOut: 36, label: "Alpine" },
    { key: "middle", rIn: 38, rOut: 59, label: "Treeline" },
    { key: "lower", rIn: 61, rOut: 80, label: "Below" },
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
                  className={`flex-1 rounded px-1.5 py-1 text-center text-[10px] font-semibold transition-opacity ${active ? "ring-2 ring-ink" : "opacity-30"}`}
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
                    : "border-good/30 bg-good/10 text-good"
              }`}
            >
              {risk.severity === "high" || risk.severity === "caution" ? (
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
              ) : (
                <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
              )}
              <div>
                <div className="font-semibold">{risk.headline}</div>
                <p className="mt-0.5 text-ink-soft">{risk.detail}</p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-ink-faint">
            <span>Live {bulletin.sourceLabel ?? bulletin.centerName} forecast · Inner ring = Alpine, Middle = Treeline, Outer = Below</span>
            {bulletin.link && (
              <a href={bulletin.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                Official bulletin <ExternalLink size={11} aria-hidden />
              </a>
            )}
          </div>
        </div>

        {/* SVG 3-Ring Aspect × Elevation Avalanche Danger Rose */}
        <div className="mx-auto shrink-0 sm:mx-0">
          <svg viewBox="0 0 200 200" className={compact ? "h-36 w-36" : "h-44 w-44"} role="img" aria-label={`Avalanche danger rose for ${bulletin.zoneName}`}>
            {rings.map((ring) =>
              COMPASS_8.map((aspect, idx) => {
                const start = idx * 45 - 22.5;
                const end = idx * 45 + 22.5;
                const lvl = bulletin.rose[ring.key][aspect];
                const col = DANGER_META[lvl].color;
                const isTourAspect = highlightAspect === aspect;
                return (
                  <path
                    key={`${ring.key}-${aspect}`}
                    d={wedgePath(100, 100, ring.rIn, ring.rOut, start, end)}
                    fill={col}
                    fillOpacity={lvl < 1 ? 0.3 : 0.88}
                    stroke={isTourAspect ? "var(--color-accent)" : "var(--color-surface)"}
                    strokeWidth={isTourAspect ? 2.2 : 1.2}
                  />
                );
              }),
            )}
            <circle cx={100} cy={100} r={12} fill="var(--color-surface)" stroke="var(--color-line-strong)" strokeWidth={1} />
            <text x={100} y={103.5} textAnchor="middle" fill="var(--color-ink)" fontSize="8" fontWeight="700">
              {bulletin.dangerLevel >= 1 ? `L${bulletin.dangerLevel}` : "—"}
            </text>
            {COMPASS_8.map((aspect, idx) => {
              const rad = ((idx * 45 - 90) * Math.PI) / 180;
              const lx = 100 + 91 * Math.cos(rad);
              const ly = 100 + 91 * Math.sin(rad) + 3.5;
              const isTourAspect = highlightAspect === aspect;
              return (
                <text
                  key={aspect}
                  x={lx.toFixed(1)}
                  y={ly.toFixed(1)}
                  textAnchor="middle"
                  fill={isTourAspect ? "var(--color-accent)" : "var(--color-ink-soft)"}
                  fontSize={aspect.length === 1 ? "10" : "8.5"}
                  fontWeight={isTourAspect || aspect.length === 1 ? "700" : "500"}
                >
                  {aspect}
                </text>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}
