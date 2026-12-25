import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { ApiUploadFile } from "../apiTypes";
import { type ImportFile, importFiles, summarizeImport } from "./importFiles";
import type { ExtractedGpx } from "./migrator";

const file = (name: string, text = `<gpx>${name}</gpx>`): ImportFile => ({ name, read: async () => strToU8(text) });
const season = (n: number) => Array.from({ length: n }, (_, i) => file(`day${i}.gpx`));
const saved = (t: ExtractedGpx): ApiUploadFile => ({ fileName: t.name, saved: [{ id: t.name, localDate: "2026-01-01", resortName: "Alta", verticalM: 1000, flagged: false }], notes: [] });

/** A server that saves everything, noting the size of each request. */
function server(respond: (tracks: ExtractedGpx[]) => ApiUploadFile[] = (tracks) => tracks.map(saved)) {
  const requests: number[] = [];
  const results: ApiUploadFile[] = [];
  return { requests, results, send: async (tracks: ExtractedGpx[]) => (requests.push(tracks.length), respond(tracks)), add: (r: ApiUploadFile[]) => void results.push(...r) };
}

describe("importFiles", () => {
  it("sends a season in batches, so it stays under the server's limit on requests", async () => {
    const s = server();
    const { left, error } = await importFiles({ files: season(25), tracks: [] }, s.send, s.add);
    expect(s.requests).toEqual([10, 10, 5]);
    expect(new Set(s.results.map((r) => r.fileName)).size).toBe(25);
    expect(left).toEqual({ files: [], tracks: [] });
    expect(error).toBeUndefined();
  });

  it("splits up big tracks", async () => {
    const s = server();
    await importFiles({ files: [0, 1, 2].map((i) => file(`${i}.gpx`, "x".repeat(9_000_000))), tracks: [] }, s.send, s.add);
    expect(s.requests).toEqual([1, 1, 1]);
  });

  it("carries on where it stopped after the connection drops", async () => {
    let online = false;
    const s = server((tracks) => {
      if (s.requests.length === 2 && !online) throw new Error("Network request failed");
      return tracks.map(saved);
    });
    const first = await importFiles({ files: season(25), tracks: [] }, s.send, s.add);
    expect(first.error).toBe("Network request failed");
    expect(s.results).toHaveLength(10);
    online = true;
    const second = await importFiles(first.left, s.send, s.add);
    expect(second.left).toEqual({ files: [], tracks: [] });
    expect(s.results.map((r) => r.fileName).sort()).toEqual(season(25).map((f) => f.name).sort());
  });

  it("keeps a track the server failed to save, and doesn't report it as done", async () => {
    const s = server((tracks) => tracks.map((t) => (t.name === "day1.gpx" ? { fileName: t.name, saved: [], notes: [], error: "Try again.", retry: true } : saved(t))));
    const { left, error } = await importFiles({ files: season(3), tracks: [] }, s.send, s.add);
    expect(left.tracks.map((t) => t.name)).toEqual(["day1.gpx"]);
    expect(error).toBe("Try again.");
    expect(s.results.map((r) => r.fileName)).toEqual(["day0.gpx", "day2.gpx"]);
  });

  it("says what's wrong with files it can't use, and imports the rest", async () => {
    const s = server();
    const unreadable: ImportFile = { name: "icloud.gpx", read: () => Promise.reject(new Error("no")) };
    const huge: ImportFile = { ...file("huge.zip"), size: 2 ** 31 };
    await importFiles({ files: [file("notes.pdf"), file("broken.zip"), unreadable, huge, file("good.gpx")], tracks: [] }, s.send, s.add);
    const { days, problems } = summarizeImport(s.results);
    expect(days.map((d) => d.id)).toEqual(["good.gpx"]);
    expect(problems.map((p) => p.fileName)).toEqual(["notes.pdf", "broken.zip", "icloud.gpx", "huge.zip"]);
  });

  it("unpacks a zip of a season", async () => {
    const s = server();
    const zip = zipSync(Object.fromEntries(season(12).map((f) => [`Slopes/${f.name}`, strToU8("<gpx/>")])));
    await importFiles({ files: [{ name: "season.zip", read: async () => zip }], tracks: [] }, s.send, s.add);
    expect(s.requests).toEqual([10, 2]);
  });
});

describe("summarizeImport", () => {
  it("lists each day once, newest first, and counts the ones already there", () => {
    const day = (id: string, localDate: string) => ({ id, localDate, resortName: null, verticalM: 1, flagged: false });
    const s = summarizeImport([
      { fileName: "am.gpx", saved: [day("a", "2026-01-02")], notes: [] },
      { fileName: "pm.gpx", saved: [day("a", "2026-01-02"), day("b", "2026-02-01")], notes: [] },
      { fileName: "old.gpx", saved: [], notes: ["2025-12-24: already uploaded", "No ski days found in this file."] },
    ]);
    expect(s.days.map((d) => d.id)).toEqual(["b", "a"]);
    expect(s.duplicates).toBe(1);
    expect(s.problems).toEqual([{ fileName: "old.gpx", text: "No ski days found in this file." }]);
  });
});
