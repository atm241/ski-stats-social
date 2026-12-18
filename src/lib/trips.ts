import "server-only";
import type { Prisma, User } from "@/generated/prisma/client";
import { completion, runCatalog } from "./completion";
import { prisma } from "./db";
import { totals } from "./days";
import { loadMountain, mountainSlugForResort } from "./mountain/registry";
import { dayFilter, visibleDays } from "./privacy";
import { friendIds } from "./social";
import { calendarGapDays, clusterTripDays, pickPrimaryResort, refreshAutoTripTitle, sameTripRegion } from "./tripCluster";
import type { Visibility } from "./visibility";

/**
 * Multi-day Trip Chapters: auto-clusters consecutive ski days (<=1 rest day gap in the same region)
 * into editable Trip records with cumulative 3D mountain conquest and auto-linked crew stats.
 */

export async function autoClusterTrips(userId: string) {
  const [ungrouped, existing] = await Promise.all([
    prisma.skiDay.findMany({
      where: { userId, tripId: null },
      orderBy: [{ localDate: "asc" }, { startedAt: "asc" }],
      select: { id: true, localDate: true, resortName: true, resortCountry: true, verticalM: true, visibility: true },
    }),
    prisma.trip.findMany({
      where: { userId },
      include: { days: { select: { id: true, localDate: true, resortName: true, resortCountry: true, verticalM: true, visibility: true } } },
    }),
  ]);
  if (!ungrouped.length) return;

  const remaining: typeof ungrouped = [];
  for (const day of ungrouped) {
    // Check if this day naturally extends an existing trip (<= 2 calendar days from its edges in same region)
    const match = existing.find((t) => {
      const ref = t.days[0];
      const regionOk = ref ? sameTripRegion(ref, day) : !t.primaryResort || t.primaryResort === day.resortName;
      if (!regionOk) return false;
      const inBounds = day.localDate >= t.startDate && day.localDate <= t.endDate;
      return inBounds || calendarGapDays(day.localDate, t.startDate) <= 2 || calendarGapDays(day.localDate, t.endDate) <= 2;
    });
    if (match) {
      const prevDays = [...match.days];
      const prevPrimaryResort = match.primaryResort;
      match.days.push(day);
      const startDate = day.localDate < match.startDate ? day.localDate : match.startDate;
      const endDate = day.localDate > match.endDate ? day.localDate : match.endDate;
      const primaryResort = pickPrimaryResort(match.days) ?? match.primaryResort;
      const title = refreshAutoTripTitle(match.title, prevDays, prevPrimaryResort, match.days, primaryResort);
      match.startDate = startDate;
      match.endDate = endDate;
      match.primaryResort = primaryResort;
      match.title = title;
      await prisma.$transaction([
        prisma.skiDay.update({ where: { id: day.id }, data: { tripId: match.id } }),
        prisma.trip.update({ where: { id: match.id }, data: { title, startDate, endDate, primaryResort } }),
      ]);
    } else {
      remaining.push(day);
    }
  }

  const clusters = clusterTripDays(remaining);
  for (const c of clusters) {
    await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.create({
        data: {
          userId,
          title: c.title,
          startDate: c.startDate,
          endDate: c.endDate,
          primaryResort: c.primaryResort,
          visibility: c.visibility,
        },
      });
      await tx.skiDay.updateMany({ where: { id: { in: c.dayIds } }, data: { tripId: trip.id } });
    });
  }
}

export interface TripSummary {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  primaryResort: string | null;
  mountain: string | null;
  dayCount: number;
  verticalM: number;
  runCount: number;
  visibility: string;
}

/** Lists a skier's trips that have at least one day `me` may see, newest first. */
export async function userTrips(userId: string, me: Pick<User, "id"> | null): Promise<TripSummary[]> {
  const [trips, canSee] = await Promise.all([
    prisma.trip.findMany({
      where: { userId },
      orderBy: { startDate: "desc" },
      include: { days: { orderBy: [{ localDate: "asc" }, { startedAt: "asc" }] } },
    }),
    dayFilter(me),
  ]);
  const out: TripSummary[] = [];
  for (const t of trips) {
    const visible = t.days.filter(canSee);
    if (!visible.length) continue;
    const unflagged = visible.filter((d) => !d.flagged);
    out.push({
      id: t.id,
      title: t.title,
      startDate: visible[0].localDate,
      endDate: visible[visible.length - 1].localDate,
      primaryResort: t.primaryResort ?? visible[0].resortName,
      mountain: await mountainSlugForResort(t.primaryResort ?? visible[0].resortName),
      dayCount: new Set(visible.map((d) => d.localDate)).size,
      verticalM: unflagged.reduce((s, d) => s + d.verticalM, 0),
      runCount: unflagged.reduce((s, d) => s + d.runCount, 0),
      visibility: t.visibility,
    });
  }
  return out;
}

export async function loadTrip(tripId: string, me: Pick<User, "id"> | null, opts: { shared?: boolean } = {}) {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      user: true,
      days: { orderBy: [{ localDate: "asc" }, { startedAt: "asc" }] },
    },
  });
  if (!trip) return null;

  const isMine = !opts.shared && me?.id === trip.userId;
  const canSee = opts.shared ? () => true : await dayFilter(me);
  const days = trip.days.filter(canSee);
  if (!days.length) return null;

  const counted = days.filter((d) => !d.flagged);
  const tripTotals = totals(counted);
  const runs = counted.reduce((a, d) => a + d.runCount, 0);
  const lifts = counted.reduce((a, d) => a + d.liftCount, 0);
  const maxSpeedMps = Math.max(0, ...counted.map((d) => d.maxSpeedMps));

  // Find the primary 3D mountain in this trip (prefer primaryResort, else first day with a 3D map)
  let mountain = await mountainSlugForResort(trip.primaryResort);
  if (!mountain) {
    for (const d of days) {
      mountain = await mountainSlugForResort(d.resortName);
      if (mountain) break;
    }
  }

  // Auto-linked crew across all visible days of this trip
  const companionVisible: Prisma.SkiDayWhereInput = opts.shared ? { visibility: "public" } : await visibleDays(me);
  const ownerFriends = await friendIds(trip.userId);
  const dayIds = days.map((d) => d.id);
  const [companionRows, shareRow] = await Promise.all([
    ownerFriends.length
      ? prisma.dayCompanion.findMany({
          where: { dayId: { in: dayIds }, companionUserId: { in: ownerFriends }, companionDay: companionVisible },
          include: { companionDay: { include: { user: true } } },
        })
      : Promise.resolve([]),
    isMine
      ? prisma.shareLink.findFirst({ where: { ownerId: me!.id, tripId: trip.id, revokedAt: null }, orderBy: { createdAt: "desc" }, select: { code: true } })
      : Promise.resolve(null),
  ]);

  const crewMap = new Map<string, { user: User; sharedDays: Set<string>; runs: number; lifts: number; sharedS: number }>();
  for (const row of companionRows) {
    const u = row.companionDay.user;
    const entry = crewMap.get(u.id) ?? { user: u, sharedDays: new Set<string>(), runs: 0, lifts: 0, sharedS: 0 };
    entry.sharedDays.add(row.dayId);
    entry.runs += row.runs;
    entry.lifts += row.lifts;
    entry.sharedS += row.sharedS;
    crewMap.set(u.id, entry);
  }
  const crew = [...crewMap.values()]
    .map((c) => ({ user: c.user, sharedDays: c.sharedDays.size, runs: c.runs, lifts: c.lifts, sharedS: c.sharedS }))
    .sort((a, b) => b.sharedS - a.sharedS);

  // Cumulative 3D Conquest on the primary mountain (runs unlocked during this trip + first-time unlocks!)
  let conquest: {
    slug: string;
    name: string;
    completion: ReturnType<typeof completion>;
    newlyUnlocked: string[];
    liftsRidden: string[];
    totalLifts: number;
  } | null = null;

  if (mountain && counted.length) {
    const countedIds = counted.map((d) => d.id);
    const [tripTrailRows, priorTrailRows, tripLiftRows, mData] = await Promise.all([
      prisma.runTrail.findMany({ where: { mountain, flagged: false, run: { dayId: { in: countedIds } } }, select: { trail: true }, distinct: ["trail"] }),
      prisma.runTrail.findMany({
        where: { mountain, userId: trip.userId, flagged: false, run: { day: { localDate: { lt: trip.startDate }, flagged: false } } },
        select: { trail: true },
        distinct: ["trail"],
      }),
      prisma.liftRide.findMany({ where: { mountain, dayId: { in: countedIds }, flagged: false }, select: { lift: true }, distinct: ["lift"] }),
      loadMountain(mountain),
    ]);
    const catalog = runCatalog(mData);
    const tripNames = tripTrailRows.map((r) => r.trail).filter((n) => catalog.has(n));
    const priorSet = new Set(priorTrailRows.map((r) => r.trail));
    const newlyUnlocked = tripNames.filter((n) => !priorSet.has(n)).sort();
    const totalLifts = new Set(mData.lifts.map((l) => l.name).filter(Boolean)).size;
    if (tripNames.length > 0 || tripLiftRows.length > 0) {
      conquest = {
        slug: mountain,
        name: mData.name,
        completion: completion(catalog, tripNames),
        newlyUnlocked,
        liftsRidden: tripLiftRows.map((l) => l.lift).sort(),
        totalLifts,
      };
    }
  }

  return {
    trip,
    user: trip.user,
    isMine,
    shareCode: shareRow?.code ?? null,
    days,
    totals: tripTotals,
    runs,
    lifts,
    maxSpeedMps,
    crew,
    mountain,
    conquest,
  };
}

/** Updates a trip's title, notes, or visibility (owner only). */
export async function updateTrip(userId: string, tripId: string, patch: { title?: string; notes?: string | null; visibility?: Visibility }) {
  const existing = await prisma.trip.findUnique({ where: { id: tripId }, select: { userId: true } });
  if (!existing || existing.userId !== userId) return null;
  const data: Prisma.TripUpdateInput = {};
  if (patch.title !== undefined) {
    const clean = patch.title.trim().slice(0, 80);
    if (clean) data.title = clean;
  }
  if (patch.notes !== undefined) data.notes = patch.notes ? patch.notes.trim().slice(0, 500) : null;
  if (patch.visibility !== undefined) data.visibility = patch.visibility;
  return prisma.trip.update({ where: { id: tripId }, data });
}
