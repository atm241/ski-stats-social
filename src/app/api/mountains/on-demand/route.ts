import { NextResponse } from "next/server";
import { buildGlobalMountain } from "@/lib/mountain/terrarium";
import { clientIp, rateLimit } from "@/lib/rateLimit";

/**
 * On-demand global 3D terrain endpoint: builds a Niehues-ready MountainData JSON for ANY
 * resort or backcountry peak on Earth using AWS Terrarium DEM + OSM Overpass ski trails.
 */
export async function GET(req: Request) {
  if (!(await rateLimit(`on-demand:${clientIp(req.headers)}`, 30, 5 * 60_000))) {
    return NextResponse.json({ error: "Too many 3D terrain requests. Try again in a few minutes." }, { status: 429 });
  }
  const sp = new URL(req.url).searchParams;
  const lat = Number(sp.get("lat"));
  const lon = Number(sp.get("lon"));
  const name = (sp.get("name") ?? "Custom Backcountry").trim().slice(0, 80);
  const radiusKm = sp.get("radiusKm") ? Number(sp.get("radiusKm")) : 3.2;

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 75 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: "Valid lat (-75..75) and lon (-180..180) are required." }, { status: 400 });
  }

  const data = await buildGlobalMountain({ lat, lon, name, radiusKm: Number.isFinite(radiusKm) ? radiusKm : 3.2 });
  return NextResponse.json(data, {
    headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" },
  });
}
