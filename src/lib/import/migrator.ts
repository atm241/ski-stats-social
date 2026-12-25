import { gunzipSync, strFromU8, unzipSync } from "fflate";
import { gpxFromLocations, type RouteLocation } from "../gpx/fromLocations";

/**
 * Client-side Universal Ski Track Migrator:
 * Converts .gpx, .gpx.gz, .fit, .fit.gz (Garmin/Coros/Suunto/Strava), .slopes (Slopes zip),
 * .skiz / .kmz / .kml (Ski Tracks & Google Earth), and Strava bulk export .zip archives
 * into standard GPX files right in the browser before chunk-batching to /api/uploads.
 */

export interface ExtractedGpx {
  name: string;
  gpx: string;
}

const FIT_EPOCH_S = 631065600; // 1989-12-31T00:00:00Z
const SEMICIRCLE_TO_DEG = 180 / 2147483648;
const INVALID_SINT32 = 0x7fffffff;
const INVALID_UINT32 = 0xffffffff;
const INVALID_UINT16 = 0xffff;

const gpxName = (raw: string) => {
  const base = raw.split("/").pop() ?? raw;
  const stripped = base.replace(/\.(gpx\.gz|fit\.gz|gpx|fit|slopes|skiz|kmz|kml|csv)$/i, "");
  return `${stripped || "track"}.gpx`;
};

/** Decodes a Garmin/Coros/Strava binary .FIT file into GPX (extracting `record` msg #20 GPS fixes). */
export function parseFitToGpx(bytes: Uint8Array, fileName: string): string | null {
  if (bytes.length < 14) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = bytes[0];
  if (headerSize < 12 || headerSize > bytes.length) return null;
  const magic = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (magic !== ".FIT") return null;

  const dataSize = view.getUint32(4, true);
  const end = Math.min(bytes.length, headerSize + dataSize);
  let off = headerSize;

  type FieldDef = { num: number; size: number; baseType: number };
  type MsgDef = { globalNum: number; littleEndian: boolean; fields: FieldDef[]; devBytes: number };
  const defs = new Map<number, MsgDef>();
  const fixes: RouteLocation[] = [];
  let lastTimestamp = 0;

  while (off < end) {
    const hdr = bytes[off++];
    // Compressed timestamp header (bit 7 = 1)
    if ((hdr & 0x80) !== 0) {
      const localNum = (hdr >> 5) & 0x03;
      const timeOffset = hdr & 0x1f;
      const def = defs.get(localNum);
      if (!def) break;
      const ts = (lastTimestamp & ~0x1f) + timeOffset + (timeOffset < (lastTimestamp & 0x1f) ? 32 : 0);
      lastTimestamp = ts;
      const parsed = readFitRecord(view, off, def, ts);
      off = parsed.nextOff;
      if (parsed.fix) fixes.push(parsed.fix);
      continue;
    }

    const isDef = (hdr & 0x40) !== 0;
    const hasDev = (hdr & 0x20) !== 0;
    const localNum = hdr & 0x0f;

    if (isDef) {
      if (off + 5 > end) break;
      off++; // reserved
      const littleEndian = bytes[off++] === 0;
      const globalNum = view.getUint16(off, littleEndian);
      off += 2;
      const numFields = bytes[off++];
      const fields: FieldDef[] = [];
      for (let i = 0; i < numFields && off + 3 <= end; i++) {
        fields.push({ num: bytes[off], size: bytes[off + 1], baseType: bytes[off + 2] & 0x1f });
        off += 3;
      }
      let devBytes = 0;
      if (hasDev && off < end) {
        const numDev = bytes[off++];
        for (let i = 0; i < numDev && off + 3 <= end; i++) {
          devBytes += bytes[off + 1];
          off += 3;
        }
      }
      defs.set(localNum, { globalNum, littleEndian, fields, devBytes });
    } else {
      const def = defs.get(localNum);
      if (!def) break;
      const parsed = readFitRecord(view, off, def, undefined);
      off = parsed.nextOff;
      if (parsed.timestamp) lastTimestamp = parsed.timestamp;
      if (parsed.fix) fixes.push(parsed.fix);
    }
  }

  return fixes.length >= 2 ? gpxFromLocations(gpxName(fileName), fixes) : null;
}

function readFitRecord(
  view: DataView,
  startOff: number,
  def: { globalNum: number; littleEndian: boolean; fields: { num: number; size: number; baseType: number }[]; devBytes: number },
  compressedTs?: number,
): { nextOff: number; timestamp?: number; fix?: RouteLocation } {
  let off = startOff;
  const le = def.littleEndian;
  const isRecord = def.globalNum === 20;
  let ts = compressedTs;
  let lat: number | undefined;
  let lon: number | undefined;
  let ele: number | undefined;
  let speed: number | undefined;

  for (const f of def.fields) {
    if (off + f.size > view.byteLength) return { nextOff: view.byteLength };
    if (isRecord) {
      if (f.num === 253 && f.size === 4) {
        const v = view.getUint32(off, le);
        if (v !== INVALID_UINT32) ts = v;
      } else if (f.num === 0 && f.size === 4) {
        const v = view.getInt32(off, le);
        if (v !== INVALID_SINT32) lat = v * SEMICIRCLE_TO_DEG;
      } else if (f.num === 1 && f.size === 4) {
        const v = view.getInt32(off, le);
        if (v !== INVALID_SINT32) lon = v * SEMICIRCLE_TO_DEG;
      } else if (f.num === 78 && f.size === 4) {
        const v = view.getUint32(off, le);
        if (v !== INVALID_UINT32) ele = v / 5 - 500;
      } else if (f.num === 2 && f.size === 2 && ele === undefined) {
        const v = view.getUint16(off, le);
        if (v !== INVALID_UINT16) ele = v / 5 - 500;
      } else if (f.num === 73 && f.size === 4) {
        const v = view.getUint32(off, le);
        if (v !== INVALID_UINT32) speed = v / 1000;
      } else if (f.num === 6 && f.size === 2 && speed === undefined) {
        const v = view.getUint16(off, le);
        if (v !== INVALID_UINT16) speed = v / 1000;
      }
    }
    off += f.size;
  }
  off += def.devBytes;

  const fix: RouteLocation | undefined =
    isRecord && ts !== undefined && lat !== undefined && lon !== undefined
      ? {
          latitude: lat,
          longitude: lon,
          altitude: ele ?? 0,
          speed: speed ?? -1,
          course: -1,
          horizontalAccuracy: 5,
          verticalAccuracy: 5,
          date: new Date((ts + FIT_EPOCH_S) * 1000),
        }
      : undefined;
  return { nextOff: off, timestamp: ts, fix };
}

/** Parses Slopes (RawGPS.csv / GPS.csv) or Ski Tracks (Nodes.csv) CSV rows into GPX. */
export function parseTrackCsvToGpx(csvText: string, fileName: string): string | null {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;
  const fixes: RouteLocation[] = [];

  // If the first row is a header, read column positions by name; otherwise use Slopes' headerless 8-column layout:
  // timestamp, latitude, longitude, altitude, heading/course, speed (m/s), horizontalAccuracy, verticalAccuracy
  let speedIdx: number | null = null;
  let courseIdx: number | null = null;
  let hAccIdx: number | null = null;
  let vAccIdx: number | null = null;
  let startRow = 0;

  if (/^[a-zA-Z]/.test(lines[0].trim())) {
    const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
    const findCol = (re: RegExp) => {
      const idx = header.findIndex((h) => re.test(h));
      return idx >= 0 ? idx : null;
    };
    speedIdx = findCol(/^(speed|spd)$/);
    courseIdx = findCol(/^(course|heading|bearing|azimuth)$/);
    hAccIdx = findCol(/^(hacc|h_acc|horizontal_?accuracy|hdop)$/);
    vAccIdx = findCol(/^(vacc|v_acc|vertical_?accuracy|vdop)$/);
    startRow = 1;
  }

  for (let i = startRow; i < lines.length; i++) {
    const line = lines[i];
    if (/^[a-zA-Z]/.test(line.trim())) continue;
    const cols = line.split(",").map((c) => Number(c.trim()));
    if (cols.length < 4 || !Number.isFinite(cols[0]) || !Number.isFinite(cols[1]) || !Number.isFinite(cols[2])) continue;
    // Slopes & Ski Tracks store Unix timestamp in seconds (or ms if > 1e11)
    const rawT = cols[0];
    const ms = rawT > 1e11 ? rawT : rawT * 1000;
    const lat = cols[1];
    const lon = cols[2];
    const ele = Number.isFinite(cols[3]) ? cols[3] : 0;

    let spd = -1;
    let course = -1;
    let hAcc = 5;
    let vAcc = 5;

    if (startRow === 1) {
      if (speedIdx != null && Number.isFinite(cols[speedIdx]) && cols[speedIdx] >= 0) spd = cols[speedIdx];
      if (courseIdx != null && Number.isFinite(cols[courseIdx]) && cols[courseIdx] >= 0) course = cols[courseIdx];
      if (hAccIdx != null && Number.isFinite(cols[hAccIdx]) && cols[hAccIdx] >= 0) hAcc = cols[hAccIdx];
      if (vAccIdx != null && Number.isFinite(cols[vAccIdx]) && cols[vAccIdx] >= 0) vAcc = cols[vAccIdx];
    } else if (cols.length >= 8) {
      // Real iOS Slopes RawGPS.csv / GPS.csv: ts, lat, lon, alt, course, speed, hAcc, vAcc
      if (Number.isFinite(cols[4]) && cols[4] >= 0) course = cols[4];
      if (Number.isFinite(cols[5]) && cols[5] >= 0 && cols[5] < 80) spd = cols[5];
      if (Number.isFinite(cols[6]) && cols[6] >= 0) hAcc = cols[6];
      if (Number.isFinite(cols[7]) && cols[7] >= 0) vAcc = cols[7];
    } else if (cols.length >= 6) {
      if (Number.isFinite(cols[4]) && cols[4] >= 0) course = cols[4];
      if (Number.isFinite(cols[5]) && cols[5] >= 0 && cols[5] < 80) spd = cols[5];
    } else if (cols.length >= 5 && Number.isFinite(cols[4]) && cols[4] >= 0 && cols[4] < 80) {
      spd = cols[4];
    }

    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;
    fixes.push({
      latitude: lat,
      longitude: lon,
      altitude: ele,
      speed: spd,
      course,
      horizontalAccuracy: hAcc,
      verticalAccuracy: vAcc,
      date: new Date(ms),
    });
  }
  return fixes.length >= 2 ? gpxFromLocations(gpxName(fileName), fixes) : null;
}

const TRACK_OR_CSV = /\.(csv|gpx|gpx\.gz|fit|fit\.gz|slopes|skiz|kmz|kml)$/i;
const WINTER_ACTIVITY = /ski|snowboard|snowshoe/i;

/** Parses Strava's activities.csv (when present in a Strava export zip) to return only winter-sport filenames. */
function stravaWinterFiles(csvText: string): Set<string> | null {
  const lines = csvText.split(/\r?\n/);
  if (lines.length < 2) return null;
  const header = parseCsvRow(lines[0]).map((h) => h.toLowerCase());
  const typeIdx = header.indexOf("activity type");
  const fileIdx = header.indexOf("filename");
  if (typeIdx === -1 || fileIdx === -1) return null;
  const allowed = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = parseCsvRow(lines[i]);
    if (WINTER_ACTIVITY.test(cols[typeIdx] ?? "") && cols[fileIdx]) {
      allowed.add(cols[fileIdx].trim());
    }
  }
  return allowed;
}

function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Parses Ski Tracks / Google Earth KML (`<gx:Track>` or timestamped `<Placemark>` points) into GPX. */
export function parseKmlToGpx(kmlText: string, fileName: string): string | null {
  const fixes: RouteLocation[] = [];

  // 1) Standard `<gx:Track>` blocks containing `<when>` + `<gx:coord>lon lat ele</gx:coord>`
  const trackRe = /<gx:Track\b[^>]*>([\s\S]*?)<\/gx:Track>/gi;
  let trackMatch: RegExpExecArray | null;
  while ((trackMatch = trackRe.exec(kmlText)) !== null) {
    const body = trackMatch[1];
    const whens: number[] = [];
    const coords: [number, number, number][] = [];
    const whenRe = /<when>([^<]+)<\/when>/gi;
    let m: RegExpExecArray | null;
    while ((m = whenRe.exec(body)) !== null) {
      const ms = Date.parse(m[1].trim());
      if (Number.isFinite(ms)) whens.push(ms);
    }
    const coordRe = /<gx:coord>([^<]+)<\/gx:coord>/gi;
    while ((m = coordRe.exec(body)) !== null) {
      const parts = m[1].trim().split(/[\s,]+/).map(Number);
      if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        coords.push([parts[0], parts[1], Number.isFinite(parts[2]) ? parts[2] : 0]);
      }
    }
    const count = Math.min(whens.length, coords.length);
    for (let i = 0; i < count; i++) {
      const [lon, lat, ele] = coords[i];
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;
      fixes.push({
        latitude: lat,
        longitude: lon,
        altitude: ele,
        speed: -1,
        course: -1,
        horizontalAccuracy: 5,
        verticalAccuracy: 5,
        date: new Date(whens[i]),
      });
    }
  }

  // 2) Fallback: timestamped `<Placemark>` elements with `<TimeStamp><when>` + `<coordinates>lon,lat,ele</coordinates>`
  if (fixes.length < 2) {
    const pmRe = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi;
    let pm: RegExpExecArray | null;
    while ((pm = pmRe.exec(kmlText)) !== null) {
      const body = pm[1];
      const w = body.match(/<when>([^<]+)<\/when>/i);
      const c = body.match(/<coordinates>([^<]+)<\/coordinates>/i);
      if (!w || !c) continue;
      const ms = Date.parse(w[1].trim());
      const parts = c[1].trim().split(/[\s,]+/).map(Number);
      if (!Number.isFinite(ms) || parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) continue;
      const [lon, lat, ele = 0] = parts;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;
      fixes.push({
        latitude: lat,
        longitude: lon,
        altitude: Number.isFinite(ele) ? ele : 0,
        speed: -1,
        course: -1,
        horizontalAccuracy: 5,
        verticalAccuracy: 5,
        date: new Date(ms),
      });
    }
  }

  if (fixes.length < 2) return null;
  fixes.sort((a, b) => a.date.getTime() - b.date.getTime());
  return gpxFromLocations(gpxName(fileName), fixes);
}

/** Extracts one or more GPX tracks from any supported ski file (.gpx, .gpx.gz, .fit, .fit.gz, .slopes, .skiz, .kmz, .kml, .zip). */
export function extractGpxFromBuffer(fileName: string, bytes: Uint8Array): ExtractedGpx[] {
  const lower = fileName.toLowerCase();

  if (lower.endsWith(".gpx")) {
    return [{ name: gpxName(fileName), gpx: strFromU8(bytes) }];
  }
  if (lower.endsWith(".gpx.gz")) {
    return [{ name: gpxName(fileName), gpx: strFromU8(gunzipSync(bytes)) }];
  }
  if (lower.endsWith(".kml")) {
    const gpx = parseKmlToGpx(strFromU8(bytes), fileName);
    return gpx ? [{ name: gpxName(fileName), gpx }] : [];
  }
  if (lower.endsWith(".fit")) {
    const gpx = parseFitToGpx(bytes, fileName);
    return gpx ? [{ name: gpxName(fileName), gpx }] : [];
  }
  if (lower.endsWith(".fit.gz")) {
    const gpx = parseFitToGpx(gunzipSync(bytes), fileName);
    return gpx ? [{ name: gpxName(fileName), gpx }] : [];
  }

  // .slopes, .skiz, .kmz, or .zip (including Strava bulk export zips)
  if (lower.endsWith(".slopes") || lower.endsWith(".skiz") || lower.endsWith(".kmz") || lower.endsWith(".zip")) {
    // a Strava archive also holds every photo and video: leave those packed
    const entries = unzipSync(bytes, { filter: (f) => TRACK_OR_CSV.test(f.name) });
    const names = Object.keys(entries);

    // Ski Tracks / Google Earth .kmz archive (ZIP containing doc.kml / *.kml)
    if (lower.endsWith(".kmz")) {
      const kmlKeys = names.filter((k) => k.toLowerCase().endsWith(".kml") && !k.includes("__MACOSX/"));
      const out: ExtractedGpx[] = [];
      for (const k of kmlKeys) {
        const gpx = parseKmlToGpx(strFromU8(entries[k]), kmlKeys.length === 1 ? fileName : k);
        if (gpx) out.push({ name: gpxName(kmlKeys.length === 1 ? fileName : k), gpx });
      }
      return out;
    }

    // Check for Strava bulk archive (activities.csv)
    const stravaCsvKey = names.find((k) => k.toLowerCase() === "activities.csv" || k.toLowerCase().endsWith("/activities.csv"));
    const stravaAllowed = stravaCsvKey ? stravaWinterFiles(strFromU8(entries[stravaCsvKey])) : null;

    // Single .slopes / .skiz archive with GPS.csv / RawGPS.csv / Nodes.csv
    if (lower.endsWith(".slopes") || lower.endsWith(".skiz")) {
      const innerGpx = names.find((k) => k.toLowerCase().endsWith(".gpx"));
      if (innerGpx) return [{ name: gpxName(fileName), gpx: strFromU8(entries[innerGpx]) }];
      const csvKey = names.find((k) => /(rawgps|gps|nodes|location)\.csv$/i.test(k));
      if (csvKey) {
        const gpx = parseTrackCsvToGpx(strFromU8(entries[csvKey]), fileName);
        return gpx ? [{ name: gpxName(fileName), gpx }] : [];
      }
      const kmlKey = names.find((k) => k.toLowerCase().endsWith(".kml"));
      if (kmlKey) {
        const gpx = parseKmlToGpx(strFromU8(entries[kmlKey]), fileName);
        return gpx ? [{ name: gpxName(fileName), gpx }] : [];
      }
      return [];
    }

    // Multi-file .zip archive (Strava export or folder of .gpx / .fit / .slopes / .skiz / .kmz / .kml files)
    const out: ExtractedGpx[] = [];
    for (const key of names) {
      if (key.endsWith("/") || key.includes("__MACOSX/")) continue;
      if (stravaAllowed && !stravaAllowed.has(key) && !stravaAllowed.has(key.replace(/^[^/]+\//, ""))) continue;
      if (/\.(gpx|gpx\.gz|fit|fit\.gz|slopes|skiz|kmz|kml)$/i.test(key)) {
        try {
          out.push(...extractGpxFromBuffer(key, entries[key]));
        } catch {
          // skip corrupt inner entry, continue migrating the rest
        }
      }
    }
    return out;
  }

  return [];
}
