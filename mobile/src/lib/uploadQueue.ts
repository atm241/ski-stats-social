import { Directory, File, Paths } from "expo-file-system";
import type { ApiUploadFile, ApiUploadResponse } from "@shared/apiTypes";
import { api, ApiError } from "./api";

/**
 * Durable, offline-first upload queue for recorded ski days.
 *
 * On-mountain cell service drops constantly, so a finished recording is written to disk *before*
 * any network call. Each pending day is one JSON file under `<documents>/upload-queue/`. A day only
 * leaves the queue once the server has dealt with it (the server dedupes, so a resend is harmless,
 * and a file it rejects on its merits won't do better next time). Everything else — no signal, a 5xx,
 * a dropped request, a file the server failed to save — keeps the file on disk to retry automatically next time, or on a tap.
 */

export interface UploadPayload {
  source: string;
  files: { name: string; gpx: string; tricks?: unknown[] }[];
}

export interface PendingUpload {
  id: string;
  /** Shown in the Record tab banner, e.g. the GPX file name. */
  label: string;
  createdAt: number;
  attempts: number;
  lastError?: string;
  payload: UploadPayload;
}

export interface FlushResult {
  /** Days the server accepted and that left the queue this run. */
  uploaded: number;
  /** Days still waiting on disk after this run. */
  remaining: number;
  /** Ski days the server saved, flattened across every delivered day (for navigation / toast). */
  saved: ApiUploadFile["saved"];
  notes: string[];
  lastError?: string;
}

const DIR = "upload-queue";

function queueDir(): Directory {
  const dir = new Directory(Paths.document, DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Persists a recorded day to disk and returns its queue id. Does not upload. */
export function enqueue(payload: UploadPayload, label: string): string {
  const id = newId();
  const record: PendingUpload = { id, label, createdAt: Date.now(), attempts: 0, payload };
  new File(queueDir(), `${id}.json`).writeSync(JSON.stringify(record));
  return id;
}

/** Every day waiting on disk, oldest first. Unreadable files are dropped. */
export function listPending(): PendingUpload[] {
  const dir = new Directory(Paths.document, DIR);
  if (!dir.exists) return [];
  const out: PendingUpload[] = [];
  for (const entry of dir.list()) {
    if (!(entry instanceof File) || !entry.name.endsWith(".json")) continue;
    try {
      out.push(JSON.parse(entry.textSync()) as PendingUpload);
    } catch {
      entry.delete(); // corrupt: nothing we can do with it
    }
  }
  return out.sort((a, b) => a.createdAt - b.createdAt);
}

export const pendingCount = (): number => listPending().length;

function save(record: PendingUpload) {
  new File(queueDir(), `${record.id}.json`).writeSync(JSON.stringify(record));
}

function remove(id: string) {
  const f = new File(queueDir(), `${id}.json`);
  if (f.exists) f.delete();
}

let flushing: Promise<FlushResult> | null = null;

/**
 * Tries to upload every pending day, oldest first. Concurrent callers (a tap, an app-foreground,
 * the just-finished recording) share one run. Stops at the first network/5xx failure — if one send
 * couldn't reach the server, the rest won't either — leaving those days on disk for next time.
 */
export function flushQueue(token: string): Promise<FlushResult> {
  flushing ??= doFlush(token).finally(() => {
    flushing = null;
  });
  return flushing;
}

async function doFlush(token: string): Promise<FlushResult> {
  const saved: ApiUploadFile["saved"] = [];
  const notes: string[] = [];
  let uploaded = 0;
  let lastError: string | undefined;

  for (const record of listPending()) {
    try {
      const res = await api<ApiUploadResponse>("/api/uploads", { method: "POST", token, body: JSON.stringify(record.payload) });
      const failed = res.results.find((r) => r.retry);
      if (failed) {
        // The server hit a problem of its own with this day: keep it, but let the others through.
        lastError = failed.error ?? "Upload failed";
        save({ ...record, attempts: record.attempts + 1, lastError });
        continue;
      }
      // Saved, deduped, or rejected on its merits: retrying won't change the outcome.
      for (const r of res.results) {
        saved.push(...r.saved);
        notes.push(...r.notes);
        if (r.error) notes.push(r.error);
      }
      remove(record.id);
      uploaded++;
    } catch (e) {
      const err = e instanceof Error ? e.message : "Upload failed";
      save({ ...record, attempts: record.attempts + 1, lastError: err });
      lastError = err;
      if (e instanceof ApiError && e.status === 401) break; // bad token: every send will 401
      break; // network/5xx: the rest will fail too — try again later
    }
  }

  return { uploaded, remaining: listPending().length, saved, notes, lastError };
}
