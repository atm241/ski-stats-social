import { ImageResponse } from "next/og";
import { APP_NAME } from "@/lib/brand";
import { feet, miles, mph, prettyDate } from "@/lib/format";
import { resolveShareLink } from "@/lib/shareLinks";
import { formatDateRange } from "@/lib/tripCluster";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function ShareOgImage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const shared = await resolveShareLink(code);

  if (!shared) {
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
          <div style={{ fontSize: 26, color: "#9aa4b8", marginTop: 12 }}>Interactive 3D Ski Replays</div>
        </div>
      ),
      size,
    );
  }

  const isDay = shared.kind === "day";
  const headline = isDay ? (shared.day.resortName ?? "Backcountry") : shared.tripView.trip.title;
  const skierName = isDay ? shared.day.user.displayName : shared.tripView.user.displayName;
  const subDate = isDay
    ? prettyDate(shared.day.localDate, { month: "short", day: "numeric", year: "numeric" })
    : formatDateRange(shared.tripView.trip.startDate, shared.tripView.trip.endDate);
  const vertText = `+${feet(isDay ? shared.day.verticalM : shared.tripView.totals.verticalM)} ft`;
  const caption = isDay ? shared.day.caption : null;

  const stats: { label: string; value: string }[] = isDay
    ? [
        { label: "RUNS", value: String(shared.day.runCount) },
        { label: "TOP SPEED", value: `${mph(shared.day.maxSpeedMps)} mph` },
        { label: "DISTANCE", value: `${miles(shared.day.distanceM)} mi` },
      ]
    : [
        { label: "DAYS", value: String(shared.tripView.totals.days) },
        { label: "RUNS", value: String(shared.tripView.runs) },
        { label: "LIFTS", value: String(shared.tripView.lifts) },
      ];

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
          position: "relative",
        }}
      >
        {/* Top brand bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: "#38bdf8",
                color: "#06101f",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 26,
                fontWeight: 900,
              }}
            >
              G
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: 4 }}>GAPR</div>
          </div>
          <div
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: "#38bdf8",
              border: "1px solid rgba(56,189,248,0.4)",
              background: "rgba(56,189,248,0.12)",
              padding: "8px 18px",
              borderRadius: 999,
            }}
          >
            {isDay ? "INTERACTIVE 3D REPLAY" : "3D TRIP CONQUEST"}
          </div>
        </div>

        {/* Center resort + hero vertical */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", fontSize: 24, color: "#94a3b8", fontWeight: 600 }}>
            {`${skierName} · ${subDate}`}
          </div>
          <div style={{ display: "flex", fontSize: 64, fontWeight: 900, lineHeight: 1.05, letterSpacing: -1 }}>{headline}</div>
          <div style={{ display: "flex", fontSize: 82, fontWeight: 900, color: "#34d399", lineHeight: 1.0, marginTop: 4 }}>{vertText}</div>
          {caption ? (
            <div style={{ display: "flex", fontSize: 24, color: "#cbd5e1", marginTop: 6, maxWidth: 960 }}>
              {`“${caption.slice(0, 110)}”`}
            </div>
          ) : null}
        </div>

        {/* Bottom stats strip */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            borderTop: "1px solid rgba(148,163,184,0.22)",
            paddingTop: 26,
          }}
        >
          <div style={{ display: "flex", gap: 56 }}>
            {stats.map((st) => (
              <div key={st.label} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: 2, color: "#64748b" }}>{st.label}</div>
                <div style={{ fontSize: 34, fontWeight: 800, color: "#f8fafc" }}>{st.value}</div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 20, color: "#94a3b8", fontWeight: 600 }}>Tap to orbit in 3D →</div>
        </div>
      </div>
    ),
    size,
  );
}
