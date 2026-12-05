import { gzipSync, strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseGpx } from "../gpx/parse";
import { extractGpxFromBuffer, parseFitToGpx, parseTrackCsvToGpx } from "./migrator";

/** Builds a minimal valid binary .FIT file with 3 GPS record messages (#20). */
function makeMinimalFit(): Uint8Array {
  const FIT_EPOCH_S = 631065600;
  const DEG_TO_SEMI = 2147483648 / 180;
  // Definition message for local=0, global=20 (record), 5 fields: ts(253,4), lat(0,4), lon(1,4), enh_alt(78,4), enh_spd(73,4)
  const def = [
    0x40, 0x00, 0x00, 20, 0, 5,
    253, 4, 0x86,
    0, 4, 0x85,
    1, 4, 0x85,
    78, 4, 0x86,
    73, 4, 0x86,
  ];
  const records: number[] = [];
  const t0 = Math.floor(Date.UTC(2026, 2, 13, 16, 0, 0) / 1000) - FIT_EPOCH_S;
  const pts = [
    { dt: 0, lat: 40.65, lon: -111.51, ele: 3000, spd: 12.5 },
    { dt: 10, lat: 40.651, lon: -111.511, ele: 2950, spd: 15.0 },
    { dt: 20, lat: 40.652, lon: -111.512, ele: 2900, spd: 14.0 },
  ];
  const buf = new ArrayBuffer(21);
  const dv = new DataView(buf);
  for (const p of pts) {
    dv.setUint8(0, 0x00); // data header local=0
    dv.setUint32(1, t0 + p.dt, true);
    dv.setInt32(5, Math.round(p.lat * DEG_TO_SEMI), true);
    dv.setInt32(9, Math.round(p.lon * DEG_TO_SEMI), true);
    dv.setUint32(13, Math.round((p.ele + 500) * 5), true);
    dv.setUint32(17, Math.round(p.spd * 1000), true);
    records.push(...new Uint8Array(buf));
  }
  const payload = new Uint8Array([...def, ...records]);
  const hdr = new Uint8Array(14);
  const hdv = new DataView(hdr.buffer);
  hdr[0] = 14;
  hdr[1] = 0x20;
  hdv.setUint16(2, 2100, true);
  hdv.setUint32(4, payload.length, true);
  hdr.set(strToU8(".FIT"), 8);
  const out = new Uint8Array(14 + payload.length + 2);
  out.set(hdr, 0);
  out.set(payload, 14);
  return out;
}

describe("universal migrator", () => {
  it("decodes Garmin/Strava binary .fit and .fit.gz files into valid GPX with elevation and speed", () => {
    const fit = makeMinimalFit();
    const gpx = parseFitToGpx(fit, "garmin-day.fit")!;
    expect(gpx).not.toBeNull();
    const pts = parseGpx(gpx);
    expect(pts).toHaveLength(3);
    expect(pts[0].lat).toBeCloseTo(40.65, 4);
    expect(pts[0].ele).toBeCloseTo(3000, 1);
    expect(pts[1].speed).toBeCloseTo(15, 1);

    const fromGz = extractGpxFromBuffer("activity.fit.gz", gzipSync(fit));
    expect(fromGz).toHaveLength(1);
    expect(fromGz[0].name).toBe("activity.gpx");
  });

  it("extracts Slopes (.slopes) and Ski Tracks (.skiz) zip archives", () => {
    const csv = "time,lat,lon,alt,hAcc,vAcc,speed\n1773417600,40.65,-111.51,3000,5,4,12\n1773417610,40.651,-111.511,2950,5,4,14\n";
    expect(parseTrackCsvToGpx(csv, "day.slopes")).not.toBeNull();
    const slopesZip = zipSync({ "RawGPS.csv": strToU8(csv) });
    const extracted = extractGpxFromBuffer("park-city.slopes", slopesZip);
    expect(extracted).toHaveLength(1);
    const headerPts = parseGpx(extracted[0].gpx);
    expect(headerPts).toHaveLength(2);
    expect(headerPts[1].speed).toBeCloseTo(14, 1);

    // Headerless 8-column iOS Slopes RawGPS.csv: ts, lat, lon, alt, course, speed, hAcc, vAcc
    const realSlopesCsv = "1706196100.182,40.65,-111.51,2845.7,142.1,15.4,3.8,7.4\n1706196105.182,40.651,-111.511,2830.2,145.0,18.2,3.5,6.8\n";
    const realZip = zipSync({ "RawGPS.csv": strToU8(realSlopesCsv) });
    const realExtracted = extractGpxFromBuffer("December 4, 2026 - Deer Valley.slopes", realZip);
    expect(realExtracted).toHaveLength(1);
    const realPts = parseGpx(realExtracted[0].gpx);
    expect(realPts).toHaveLength(2);
    expect(realPts[1].speed).toBeCloseTo(18.2, 1);
  });

  it("filters Strava bulk export .zip archives to winter ski/snowboard activities only", () => {
    const fit = makeMinimalFit();
    const activitiesCsv = [
      "Activity ID,Activity Date,Activity Name,Activity Type,Filename",
      "1,2026-03-13,Powder Morning,Alpine Ski,activities/1.fit.gz",
      "2,2026-06-10,Lunch Run,Run,activities/2.fit.gz",
    ].join("\n");
    const stravaZip = zipSync({
      "activities.csv": strToU8(activitiesCsv),
      "activities/1.fit.gz": gzipSync(fit),
      "activities/2.fit.gz": gzipSync(fit),
    });
    const extracted = extractGpxFromBuffer("strava-export.zip", stravaZip);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].name).toBe("1.gpx");
  });

  it("extracts Ski Tracks .kmz and raw .kml gx:Track files into valid GPX", () => {
    const kml = `<?xml version="1.0" encoding="UTF-8"?>
      <kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
        <Document><Placemark><gx:Track>
          <when>2026-03-13T16:00:00Z</when>
          <when>2026-03-13T16:00:15Z</when>
          <when>2026-03-13T16:00:30Z</when>
          <gx:coord>-111.51 40.65 3010</gx:coord>
          <gx:coord>-111.511 40.651 2960</gx:coord>
          <gx:coord>-111.512 40.652 2910</gx:coord>
        </gx:Track></Placemark></Document>
      </kml>`;
    const kmz = zipSync({ "doc.kml": strToU8(kml) });
    const extracted = extractGpxFromBuffer("snowbird-pow.kmz", kmz);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].name).toBe("snowbird-pow.gpx");
    const pts = parseGpx(extracted[0].gpx);
    expect(pts).toHaveLength(3);
    expect(pts[0].ele).toBeCloseTo(3010, 1);
    expect(pts[2].lat).toBeCloseTo(40.652, 4);
  });
});
