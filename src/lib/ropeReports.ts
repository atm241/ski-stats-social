import "server-only";
import tzlookup from "@photostructure/tz-lookup";
import type { User } from "@/generated/prisma/client";
import { announceRope, retractRope } from "./activity";
import { runCatalog } from "./completion";
import { prisma } from "./db";
import { listMountains, loadMountain } from "./mountain/registry";
import { clock } from "./runOpenings";
import { hiddenUserIds } from "./safety";

/** Rope drops people report from the mountain. They work everywhere, including resorts that don't let software read their run status. */

const SHOWN_MS = 2 * 86_400_000;
const SHOWN_ROWS = 10;

export interface RopeReportView {
  /** Your own report, which you can take back. */
  mineId: string | null;
  run: string;
  difficulty: string | null;
  when: string;
  /** Who said so, first report first. */
  by: { username: string; displayName: string }[];
}

export async function placeOf(slug: string) {
  const m = (await listMountains()).find((x) => x.slug === slug);
  if (!m) return null;
  return { timeZone: m.lat != null && m.lon != null ? tzlookup(m.lat, m.lon) : "America/Denver" };
}
const dateIn = (t: Date, timeZone: string) => t.toLocaleDateString("en-CA", { timeZone });

/** Reports from the past two days, newest first; the same run on the same day is one entry. Signed-in people only, since a report says where someone is. */
export async function ropeReports(slug: string, me: Pick<User, "id"> | null, now = Date.now()): Promise<RopeReportView[]> {
  if (!me) return [];
  const place = await placeOf(slug);
  if (!place) return [];
  const hidden = await hiddenUserIds(me.id);
  const rows = await prisma.ropeReport.findMany({
    where: { mountain: slug, createdAt: { gt: new Date(now - SHOWN_MS) }, userId: { notIn: [...hidden] } },
    include: { user: { select: { username: true, displayName: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (!rows.length) return [];
  const catalog = runCatalog(await loadMountain(slug));
  const groups = [...Map.groupBy(rows, (r) => `${r.run}|${dateIn(r.createdAt, place.timeZone)}`).values()];
  return groups
    .sort((a, b) => b[0].createdAt.getTime() - a[0].createdAt.getTime())
    .slice(0, SHOWN_ROWS)
    .map((list) => ({
      mineId: list.find((r) => r.userId === me.id)?.id ?? null,
      run: list[0].run,
      difficulty: catalog.get(list[0].run) ?? null,
      when: clock(list[0].createdAt.getTime(), now, place.timeZone),
      by: list.map((r) => r.user),
    }));
}

/** Saves a report and tells people. Reporting the same run again that day changes nothing. */
export async function reportRope(userId: string, slug: string, run: unknown): Promise<{ error: string } | { ok: true }> {
  const place = await placeOf(slug);
  if (!place) return { error: "We don't have that mountain." };
  if (typeof run !== "string" || !runCatalog(await loadMountain(slug)).has(run)) return { error: "Pick a run from the list." };
  const now = new Date();
  const today = dateIn(now, place.timeZone);
  const latest = await prisma.ropeReport.findFirst({ where: { userId, mountain: slug, run }, orderBy: { createdAt: "desc" } });
  if (latest && dateIn(latest.createdAt, place.timeZone) === today) return { ok: true };
  await prisma.ropeReport.create({ data: { userId, mountain: slug, run, createdAt: now } });
  await announceRope(userId, slug, run, today);
  return { ok: true };
}

/** Takes back your own report, and what it told people. */
export async function removeRopeReport(userId: string, slug: string, id: string): Promise<boolean> {
  const report = await prisma.ropeReport.findFirst({ where: { id, userId, mountain: slug } });
  const place = await placeOf(slug);
  if (!report || !place) return false;
  await prisma.ropeReport.delete({ where: { id } });
  await retractRope(userId, slug, report.run, dateIn(report.createdAt, place.timeZone));
  return true;
}
