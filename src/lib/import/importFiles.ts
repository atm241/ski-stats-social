import type { ApiUploadFile } from "../apiTypes";
import { extractGpxFromBuffer, type ExtractedGpx } from "./migrator";

/**
 * Turns files someone picked on their phone into ski days: reads them one at a time (a season of files,
 * or a Strava archive, is too much to hold at once) and sends the tracks in small batches. If the
 * connection drops, what's `left` can be passed straight back in to carry on.
 */

export interface ImportFile {
  name: string;
  size?: number;
  read: () => Promise<Uint8Array>;
}

export interface ImportQueue {
  files: ImportFile[];
  /** read, but not saved by the server yet */
  tracks: ExtractedGpx[];
}

export interface ImportOutcome {
  left: ImportQueue;
  /** why `left` isn't empty */
  error?: string;
}

const BATCH_TRACKS = 10;
const BATCH_CHARS = 15_000_000;
const MAX_FILE_BYTES = 300 * 1024 * 1024;

export async function importFiles(
  queue: ImportQueue,
  send: (tracks: ExtractedGpx[]) => Promise<ApiUploadFile[]>,
  onResults: (results: ApiUploadFile[]) => void,
  onReading: (filesLeft: number) => void = () => {},
): Promise<ImportOutcome> {
  const files = [...queue.files];
  const tracks = [...queue.tracks];
  const unsaved: ExtractedGpx[] = [];
  let error: string | undefined;

  while (files.length || tracks.length) {
    while (files.length && tracks.length < BATCH_TRACKS && chars(tracks) < BATCH_CHARS) {
      onReading(files.length);
      await new Promise((r) => setTimeout(r, 0)); // unpacking blocks: let the screen update first
      const file = files.shift()!;
      const found = await readTracks(file);
      if (typeof found === "string") onResults([{ fileName: file.name, saved: [], notes: [], error: found }]);
      else tracks.push(...found);
    }
    if (!tracks.length) break;

    let n = 1;
    while (n < Math.min(BATCH_TRACKS, tracks.length) && chars(tracks.slice(0, n + 1)) <= BATCH_CHARS) n++;
    const batch = tracks.slice(0, n);
    let results: ApiUploadFile[];
    try {
      results = await send(batch);
    } catch (e) {
      return { left: { files, tracks: [...unsaved, ...tracks] }, error: e instanceof Error ? e.message : "Upload failed." };
    }
    tracks.splice(0, n);
    results.forEach((r, i) => {
      if (!r.retry) return;
      unsaved.push(batch[i]);
      error = r.error;
    });
    onResults(results.filter((r) => !r.retry));
  }
  return { left: { files: [], tracks: unsaved }, error };
}

const chars = (tracks: ExtractedGpx[]) => tracks.reduce((sum, t) => sum + t.gpx.length, 0);

/** The tracks in a file, or what to tell the person about it. */
async function readTracks(file: ImportFile): Promise<ExtractedGpx[] | string> {
  if ((file.size ?? 0) > MAX_FILE_BYTES) return "Too big to open on a phone. Upload it on the Gapr website from a computer.";
  let bytes: Uint8Array;
  try {
    bytes = await file.read();
  } catch {
    return "Couldn't open this file. If it's in iCloud, download it in the Files app first.";
  }
  try {
    const found = extractGpxFromBuffer(file.name, bytes);
    return found.length ? found : "No ski GPS tracks found in this file.";
  } catch {
    return "Couldn't unpack this file.";
  }
}

const ALREADY = /already uploaded$/;

export interface ImportSummary {
  /** newest first, each day once however many files it came from */
  days: ApiUploadFile["saved"];
  duplicates: number;
  problems: { fileName: string; text: string }[];
}

export function summarizeImport(results: ApiUploadFile[]): ImportSummary {
  const days = new Map(results.flatMap((r) => r.saved).map((d) => [d.id, d]));
  return {
    days: [...days.values()].sort((a, b) => b.localDate.localeCompare(a.localDate)),
    duplicates: results.flatMap((r) => r.notes).filter((n) => ALREADY.test(n)).length,
    problems: results.flatMap((r) => [...(r.error ? [r.error] : []), ...r.notes.filter((n) => !ALREADY.test(n))].map((text) => ({ fileName: r.fileName, text }))),
  };
}
