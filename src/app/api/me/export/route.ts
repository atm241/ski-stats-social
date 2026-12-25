import { strToU8, zipSync } from "fflate";
import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { dayDetail, WITH_TRACK } from "@/lib/dayRecord";
import { prisma } from "@/lib/db";
import { favoriteMountains } from "@/lib/favorites";
import { gpxFromLocations, type RouteLocation } from "@/lib/gpx/fromLocations";
import { rateLimit } from "@/lib/rateLimit";

const slugPart = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "backcountry";

/**
 * 1-click Permanent Data Export Vault: bundles every ski day as a standard GPX file alongside
 * `gapr-archive.json` (trips, digital quiver, maintenance logs, and day stats) into a single ZIP.
 */
export async function GET(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`export:${me.id}`, 5, 15 * 60_000))) {
    return NextResponse.json({ error: "You can download a full archive at most 5 times per 15 minutes." }, { status: 429 });
  }

  const [days, trips, gear, favorites, skiPlans] = await Promise.all([
    prisma.skiDay.findMany({ where: { userId: me.id }, orderBy: [{ localDate: "asc" }, { startedAt: "asc" }], omit: WITH_TRACK }),
    prisma.trip.findMany({
      where: { userId: me.id },
      orderBy: { startDate: "asc" },
      select: { id: true, title: true, startDate: true, endDate: true, primaryResort: true, notes: true, visibility: true },
    }),
    prisma.gearItem.findMany({
      where: { userId: me.id },
      orderBy: { createdAt: "asc" },
      include: { logs: { orderBy: { date: "desc" } } },
    }),
    favoriteMountains(me.id),
    prisma.skiPlan.findMany({ where: { userId: me.id }, orderBy: { date: "asc" }, select: { date: true, mountainSlug: true } }),
  ]);

  const files: Record<string, Uint8Array> = {};
  const daySummaries = days.map((d) => {
    const { track, segments } = dayDetail(d);
    const resortLabel = d.resortName ?? "Backcountry";
    const gpxPath = `days/${d.localDate}_${slugPart(resortLabel)}_${d.id.slice(-6)}.gpx`;
    const locations: RouteLocation[] = track.pts.map(([dt, lat, lon, ele]) => ({
      latitude: lat,
      longitude: lon,
      altitude: ele,
      speed: -1,
      course: -1,
      horizontalAccuracy: 5,
      verticalAccuracy: 5,
      date: new Date(track.t0 + dt * 1000),
    }));
    if (locations.length > 0) {
      files[gpxPath] = strToU8(gpxFromLocations(`${d.localDate} ${resortLabel}`, locations));
    }
    return {
      id: d.id,
      localDate: d.localDate,
      seasonKey: d.seasonKey,
      timezone: d.timezone,
      startedAt: d.startedAt.toISOString(),
      endedAt: d.endedAt.toISOString(),
      kind: d.kind,
      resortName: d.resortName,
      resortCountry: d.resortCountry,
      visibility: d.visibility,
      verticalM: d.verticalM,
      uphillM: d.uphillM,
      distanceM: d.distanceM,
      maxSpeedMps: d.maxSpeedMps,
      runCount: d.runCount,
      liftCount: d.liftCount,
      skiTimeS: d.skiTimeS,
      liftTimeS: d.liftTimeS,
      liftWaitS: d.liftWaitS,
      skinTimeS: d.skinTimeS,
      longestRunM: d.longestRunM,
      tallestRunM: d.tallestRunM,
      peakEleM: d.peakEleM,
      tripId: d.tripId,
      gearId: d.gearId,
      source: d.source,
      fileName: d.fileName,
      gpxFile: locations.length > 0 ? gpxPath : null,
      segments,
    };
  });

  const archive = {
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    user: { username: me.username, displayName: me.displayName },
    counts: { days: days.length, trips: trips.length, gear: gear.length },
    days: daySummaries,
    trips,
    gear,
    favoriteMountains: favorites,
    skiPlans,
  };
  files["gapr-archive.json"] = strToU8(JSON.stringify(archive, null, 2));

  const zip = zipSync(files, { level: 6 });
  const body = new Uint8Array(zip.byteLength);
  body.set(zip);
  const safeUser = slugPart(me.username);
  return new Response(body, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="gapr-export-${safeUser}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
