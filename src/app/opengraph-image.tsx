import { ImageResponse } from "next/og";
import { APP_NAME, LOGO } from "@/lib/brand";

export const runtime = "nodejs";
export const alt = `${APP_NAME}: your ski days, your friends and where it's snowing`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Link preview for every page without its own, such as invites and the home page. Colours match the Paper theme. */
export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", gap: 56, padding: "0 96px", background: "#f6f5f1", color: "#161c26", fontFamily: "sans-serif" }}>
        <svg width="240" height="240" viewBox="0 0 100 100" strokeWidth={LOGO.stroke} strokeLinejoin="round">
          <path d={LOGO.helmet} fill="#cf3c1f" stroke="#cf3c1f" />
          <path d={LOGO.goggles} fill="#161c26" stroke="#161c26" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", fontSize: 120, fontWeight: 800, letterSpacing: -4 }}>{APP_NAME}</div>
          <div style={{ display: "flex", fontSize: 38, color: "#4e596b" }}>Your ski days, your friends,</div>
          <div style={{ display: "flex", fontSize: 38, color: "#4e596b" }}>and where it&apos;s snowing.</div>
        </div>
      </div>
    ),
    size,
  );
}
