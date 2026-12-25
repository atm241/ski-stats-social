import type { NextConfig } from "next";

const IS_PROD = process.env.NODE_ENV === "production";

/** Baseline hardening for every response. Strict framing protection in prod; dev permits local Expo Web mobile preview iframe. */
const SECURITY_HEADERS = [
  ...(IS_PROD
    ? [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
      ]
    : [{ key: "Content-Security-Policy", value: "frame-ancestors 'self' http://localhost:8081 http://localhost:8082 http://192.168.4.29:8081 http://192.168.4.29:8082" }]),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Allow geolocation on our own origin for Crew Radar & GPS-verified Snow Pulses; block everywhere else
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }, // ignored over plain http (local dev)
];

/**
 * Dev only: lets the Expo app running in a browser (localhost:8081) call the JSON API. Native apps
 * don't need CORS. The API authenticates with Bearer tokens, and cross-origin requests carry no cookies.
 */
const DEV_API_CORS = [
  { key: "Access-Control-Allow-Origin", value: "*" },
  { key: "Access-Control-Allow-Methods", value: "GET, POST, PATCH, DELETE, OPTIONS" },
  { key: "Access-Control-Allow-Headers", value: "Authorization, Content-Type" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [
    { source: "/:path*", headers: SECURITY_HEADERS },
    // Mountain files change only when rebuilt: let browsers and CDNs reuse them for an hour.
    { source: "/mountains/:file*.json", headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" }] },
    { source: "/mountains/detail/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    { source: "/mountains/relief/:file*.jpg", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ...(process.env.NODE_ENV === "production" ? [] : [{ source: "/api/:path*", headers: DEV_API_CORS }]),
  ],
};

export default nextConfig;
