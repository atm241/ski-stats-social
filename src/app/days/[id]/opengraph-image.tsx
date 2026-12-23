import { ImageResponse } from "next/og";
import { APP_NAME, LOGO } from "@/lib/brand";
import { prisma } from "@/lib/db";
import { feet, miles, mph, prettyDate } from "@/lib/format";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Dynamic OpenGraph preview card for public /days/[id] links (private/friends days stay redacted). */
export default async function DayOgImage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const day = await prisma.skiDay.findUnique({
    where: { id },
    select: {
      visibility: true,
      resortName: true,
      localDate: true,
      verticalM: true,
      runCount: true,
      maxSpeedMps: true,
      distanceM: true,
      caption: true,
      user: { select: { displayName: true } },
    },
  });

  if (!day || day.visibility !== "public") {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            background: "linear-gradient(135deg, #070b14 0%, #0f1b2e 100%)",
            color: "#e8edf5",
            fontFamily: "sans-serif",
          }}
        >
          <div style={{ fontSize: 56, fontWeight: 900, letterSpacing: 6 }}>{APP_NAME.toUpperCase()}</div>
          <div style={{ fontSize: 26, color: "#9aa4b8", marginTop: 12 }}>3D Ski Tracking &amp; Mountain Social</div>
        </div>
      ),
      size,
    );
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background: "linear-gradient(140deg, #070b14 0%, #0d1729 55%, #12263f 100%)",
          color: "#f1f5f9",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg width="52" height="52" viewBox="0 0 100 100" strokeWidth={LOGO.stroke} strokeLinejoin="round">
              <path d={LOGO.helmet} fill="#38bdf8" stroke="#38bdf8" />
              <path d={LOGO.goggles} fill="#f1f5f9" stroke="#f1f5f9" />
            </svg>
            <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: 4 }}>GAPR</div>
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, color: "#38bdf8" }}>SKI DAY · 3D REPLAY</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", fontSize: 24, color: "#94a3b8", fontWeight: 600 }}>
            {`${day.user.displayName} · ${prettyDate(day.localDate, { month: "short", day: "numeric", year: "numeric" })}`}
          </div>
          <div style={{ display: "flex", fontSize: 64, fontWeight: 900, lineHeight: 1.05 }}>
            {day.resortName ?? "Backcountry"}
          </div>
          <div style={{ display: "flex", fontSize: 82, fontWeight: 900, color: "#34d399", lineHeight: 1.0 }}>
            {`+${feet(day.verticalM)} ft`}
          </div>
          {day.caption ? (
            <div style={{ display: "flex", fontSize: 24, color: "#cbd5e1", marginTop: 6 }}>
              {`“${day.caption.slice(0, 110)}”`}
            </div>
          ) : null}
        </div>
        <div
          style={{
            display: "flex",
            gap: 56,
            borderTop: "1px solid rgba(148,163,184,0.22)",
            paddingTop: 26,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", fontSize: 16, fontWeight: 700, letterSpacing: 2, color: "#64748b" }}>RUNS</div>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 800 }}>{String(day.runCount)}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", fontSize: 16, fontWeight: 700, letterSpacing: 2, color: "#64748b" }}>TOP SPEED</div>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 800 }}>{`${mph(day.maxSpeedMps)} mph`}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", fontSize: 16, fontWeight: 700, letterSpacing: 2, color: "#64748b" }}>DISTANCE</div>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 800 }}>{`${miles(day.distanceM)} mi`}</div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
