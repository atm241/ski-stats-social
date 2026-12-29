import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { ActivityKind } from "./activityShared";
import { isActivityKind } from "./activityShared";
import type { ApiActivityItem } from "./apiTypes";
import { avatarUrlFor } from "./avatarUrl";
import { prisma } from "./db";
import { feet, prettyDate } from "./format";
import { listMountains } from "./mountain/registry";
import { visibleDays } from "./privacy";
import { type PushMessage, pushConfigured, sendPush } from "./push";
import { hiddenUserIds } from "./safety";
import { snowInches, weekday } from "./snowReportShared";
import { followingIds, friendIds } from "./social";

/**
 * What other people did that you'd want to know: friends' new days, comments and kudos on yours, and
 * new followers. Each is stored once and may be pushed to your iPhone. Who can see it is decided when
 * it's shown or sent, so a day made private, or someone blocked, disappears from here at once.
 */

/** Older days (a season imported at once, a forgotten file) land in the feed without telling anyone. */
const NEWS_MS = 72 * 3_600_000;
/** A second comment from the same person this soon is in the list, but doesn't buzz the phone again. */
const COMMENT_QUIET_MS = 10 * 60_000;
const KEEP_MS = 90 * 86_400_000;
/** An old forecast isn't worth reading. */
const POWDER_SHOWN_MS = 4 * 86_400_000;
/** By then the runs that opened are tracked out. */
const OPENING_SHOWN_MS = 2 * 86_400_000;
const LIST_ROWS = 100;
const MAX_PUSH_BODY = 160;

type Recipient = { id: string; notifyOff: string[]; activitySeenAt: Date };
const RECIPIENT = { id: true, notifyOff: true, activitySeenAt: true } as const;
type Event = { kind: ActivityKind; actorId: string; key: string; dayId?: string; commentId?: string; mountain?: string; action?: string };

/** Never throws: a problem here mustn't fail the upload, comment or follow it's about. */
async function record(event: Event, recipientIds: string[]) {
  try {
    const { kind, actorId, key, dayId, commentId, mountain, action } = event;
    const hidden = await hiddenUserIds(actorId);
    if (hidden.has(actorId)) return; // suspended
    const to = await prisma.user.findMany({
      where: { id: { in: recipientIds.filter((id) => id !== actorId && !hidden.has(id)) }, NOT: { notifyOff: { has: kind } } },
      select: RECIPIENT,
    });
    if (!to.length) return;
    const userId = { in: to.map((u) => u.id) };
    const created = await prisma.notification.createManyAndReturn({
      data: to.map((u) => ({ userId: u.id, kind, actorId, key, dayId, commentId, mountain, action })),
      skipDuplicates: true,
      select: { id: true, userId: true, createdAt: true },
    });
    // done before and undone since: show it again where it was, without announcing it
    await prisma.notification.updateMany({ where: { userId, key, OR: [{ retracted: true }, { dayId: null }] }, data: { retracted: false, dayId } });
    if (Math.random() < 0.01) await prisma.notification.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_MS) } } });

    if (!pushConfigured()) return;
    const byId = new Map(to.map((u) => [u.id, u]));
    // whoever did this shouldn't wait for Apple
    void Promise.all(created.map((n) => push(byId.get(n.userId)!, n.id, event, n.createdAt))).catch((e) => console.error("push failed", e));
  } catch (e) {
    console.error("couldn't record activity", e);
  }
}

const retract = (actorId: string, key: string) => prisma.notification.updateMany({ where: { actorId, key }, data: { retracted: true } });

const kudosKey = (actorId: string, dayId: string) => `kudos:${actorId}:${dayId}`;
const followKey = (actorId: string) => `follow:${actorId}`;

/** Tells friends about a new day, or one just shared with them. Once per date, however many recordings it has. */
export async function announceDay(dayId: string) {
  const day = await prisma.skiDay.findUnique({ where: { id: dayId }, select: { userId: true, localDate: true, endedAt: true, visibility: true } });
  if (!day || (day.visibility !== "public" && day.visibility !== "friends") || Date.now() - day.endedAt.getTime() > NEWS_MS) return;
  await record({ kind: "day", actorId: day.userId, key: `day:${day.userId}:${day.localDate}`, dayId }, await friendIds(day.userId));
}

export const announceComment = (actorId: string, day: { id: string; userId: string }, commentId: string) =>
  record({ kind: "comment", actorId, key: `comment:${commentId}`, dayId: day.id, commentId }, [day.userId]);

export const announceKudos = (actorId: string, day: { id: string; userId: string }) => record({ kind: "kudos", actorId, key: kudosKey(actorId, day.id), dayId: day.id }, [day.userId]);
export const retractKudos = (actorId: string, dayId: string) => retract(actorId, kudosKey(actorId, dayId));

export const announceFollow = (actorId: string, userId: string) => record({ kind: "follow", actorId, key: followKey(actorId) }, [userId]);
export const retractFollow = (actorId: string, userId: string) => prisma.notification.updateMany({ where: { userId, actorId, key: followKey(actorId) }, data: { retracted: true } });

const ropeKey = (mountain: string, run: string, date: string) => `rope:${mountain}:${run}:${date}`;
/** Tells friends, and people who starred the mountain, that someone saw a run open. One run is news once a day, whoever reports it. */
export async function announceRope(actorId: string, mountain: string, run: string, date: string) {
  const [friends, fans] = await Promise.all([friendIds(actorId), prisma.favoriteMountain.findMany({ where: { mountain }, select: { userId: true } })]);
  await record({ kind: "opening", actorId, key: ropeKey(mountain, run, date), mountain, action: `opened ${run}` }, [...new Set([...friends, ...fans.map((f) => f.userId)])]);
}
export const retractRope = (actorId: string, mountain: string, run: string, date: string) => retract(actorId, ropeKey(mountain, run, date));

/** The notifications `me` may see right now. */
async function visible(me: Recipient): Promise<Prisma.NotificationWhereInput> {
  const [hidden, days] = await Promise.all([hiddenUserIds(me.id), visibleDays(me)]);
  return {
    userId: me.id,
    retracted: false,
    actorId: { notIn: [...hidden] },
    kind: { notIn: me.notifyOff },
    OR: [{ kind: "follow" }, { kind: "powder", createdAt: { gt: new Date(Date.now() - POWDER_SHOWN_MS) } }, { kind: { in: ["opening", "call"] }, createdAt: { gt: new Date(Date.now() - OPENING_SHOWN_MS) } }, { kind: { in: ["comment", "kudos"] }, day: { userId: me.id } }, { kind: "day", day: days }],
  };
}

export const unreadCount = async (me: Recipient) => prisma.notification.count({ where: { AND: [await visible(me), { createdAt: { gt: me.activitySeenAt } }] } });

const INCLUDE = {
  actor: { select: { id: true, username: true, displayName: true, color: true, avatarUpdatedAt: true } },
  day: { select: { resortName: true, localDate: true, kind: true, verticalM: true, uphillM: true, runCount: true } },
  comment: { select: { body: true } },
} as const;
type Row = Prisma.NotificationGetPayload<{ include: typeof INCLUDE }>;

function names(all: string[]) {
  if (all.length <= 2) return all.join(" and ");
  return `${all[0]} and ${all.length - 1} others`;
}

/** What it says, in the list and on the lock screen. */
function wording(n: Row, following: Set<string>): { action: string; detail: string | null } {
  const place = n.day?.resortName ?? "backcountry";
  switch (n.kind) {
    case "day": {
      const d = n.day!;
      if (!d.resortName) return { action: "went backcountry skiing", detail: d.uphillM > 0 ? `${feet(d.uphillM)} ft of climbing` : null };
      return { action: `skied ${place}`, detail: `${feet(d.verticalM)} ft · ${d.runCount} ${d.runCount === 1 ? "run" : "runs"}` };
    }
    case "comment":
      return { action: `commented on your ${place} day`, detail: n.comment!.body };
    case "kudos":
      return { action: "gave you kudos", detail: `${n.day!.resortName ?? "Backcountry"}, ${prettyDate(n.day!.localDate, { month: "short", day: "numeric" })}` };
    case "powder":
      return { action: `is due about ${snowInches(n.snowIn)}″`, detail: `Over the next 3 days.${n.bestDate ? ` ${weekday(n.bestDate)} morning looks best.` : ""}` };
    case "call":
      return { action: n.action ?? "may open new runs", detail: n.detail };
    case "opening":
      return { action: n.action ?? "opened new runs", detail: n.detail ?? `${n.actor.displayName} reported it.` };
    default:
      return { action: "followed you", detail: following.has(n.actorId) ? "You're friends now." : "Follow back to become friends." };
  }
}

/** Latest first. Kudos on one day are one entry: "Dana and 2 others gave you kudos". */
export async function activity(me: Recipient, only?: Prisma.NotificationWhereInput): Promise<ApiActivityItem[]> {
  const [where, following, mountains] = await Promise.all([visible(me), followingIds(me.id), listMountains()]);
  const mountainName = new Map(mountains.map((m) => [m.slug, m.name]));
  const rows = await prisma.notification.findMany({ where: { AND: [where, only ?? {}] }, include: INCLUDE, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: LIST_ROWS });
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = r.kind === "kudos" ? `kudos:${r.dayId}` : r.id;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const follows = new Set(following);
  return [...groups.values()].map((group) => {
    const [n] = group;
    const people = [...new Map(group.map((g) => [g.actorId, g.actor])).values()];
    return {
      id: n.id,
      kind: n.kind as ActivityKind,
      user: { username: n.actor.username, displayName: n.actor.displayName, color: n.actor.color, avatarUrl: avatarUrlFor(n.actor) },
      who: n.mountain ? (mountainName.get(n.mountain) ?? n.mountain) : names(people.map((p) => p.displayName)),
      ...wording(n, follows),
      dayId: n.dayId,
      mountain: n.mountain,
      at: n.createdAt.getTime(),
      unread: n.createdAt > me.activitySeenAt,
    };
  });
}

/** Everything up to `at` (the newest entry they were shown) has been seen. */
export async function markSeen(userId: string, at: number) {
  const seen = new Date(Math.min(at, Date.now()));
  await prisma.user.updateMany({ where: { id: userId, activitySeenAt: { lt: seen } }, data: { activitySeenAt: seen } });
}

/** Turns one kind of activity on or off, in the list and on the phone. */
export async function setNotify(me: { id: string; notifyOff: string[] }, kind: ActivityKind, on: boolean): Promise<string[]> {
  const notifyOff = [...new Set([...me.notifyOff.filter((k) => isActivityKind(k) && k !== kind), ...(on ? [] : [kind])])];
  await prisma.user.update({ where: { id: me.id }, data: { notifyOff } });
  return notifyOff;
}

/** Sends one stored notification to its owner's phones, if they may still see it. */
async function push(to: Recipient, id: string, event: Event, createdAt: Date) {
  const devices = await prisma.pushDevice.findMany({ where: { userId: to.id }, select: { token: true } });
  if (!devices.length) return;
  if (event.kind === "comment") {
    const justBefore = await prisma.notification.count({
      where: { userId: to.id, kind: "comment", actorId: event.actorId, dayId: event.dayId, id: { not: id }, createdAt: { gt: new Date(createdAt.getTime() - COMMENT_QUIET_MS), lte: createdAt } },
    });
    if (justBefore) return;
  }
  const [[item], badge] = await Promise.all([activity(to, { id }), unreadCount(to)]);
  if (!item) return;
  await deliver(to.id, devices, {
    id,
    title: `${item.who} ${item.action}`,
    body: item.detail,
    badge,
    thread: item.dayId ? `day:${item.dayId}` : item.kind,
    url: item.mountain ? `/mountain/${item.mountain}/openings` : item.dayId ? `/day/${item.dayId}` : `/u/${item.user.username}`,
    sound: item.kind === "comment",
    passive: item.kind === "kudos",
  });
}

async function deliver(userId: string, devices: { token: string }[], message: PushMessage) {
  const { body } = message;
  if (body && body.length > MAX_PUSH_BODY) message = { ...message, body: `${body.slice(0, MAX_PUSH_BODY - 1).trimEnd()}…` };
  for (const { token } of devices) {
    if ((await sendPush(token, message)) === "gone") await prisma.pushDevice.deleteMany({ where: { token, userId } });
  }
}

export interface PowderNews {
  mountain: string;
  snowIn: number;
  bestDate: string | null;
}

/**
 * Tells someone about snow due at their favorites, snowiest first. Each mountain gets its own entry in
 * the list, but one storm over several is one notification on the phone.
 */
export async function announcePowder(userId: string, news: PowderNews[], today: string) {
  const created = await prisma.notification.createManyAndReturn({
    data: news.map((n) => ({ userId, actorId: userId, kind: "powder", key: `powder:${n.mountain}:${today}`, ...n })),
    skipDuplicates: true,
    select: { id: true, mountain: true, snowIn: true },
  });
  await pushMountain(userId, created, "powder", (m) => `/mountain/${m}`, async (rest) => {
    const mountains = await listMountains();
    return rest.map((n) => `${mountains.find((m) => m.slug === n.mountain)?.name ?? n.mountain} ${snowInches(n.snowIn)}″`);
  });
}

export interface OpeningNews {
  mountain: string;
  /** the part of the mountain */
  area: string;
  snowIn: number;
  action: string;
  detail: string;
}

/** Tells someone what just opened at a favorite. Each part of a mountain is news once a day. */
export async function announceOpenings(userId: string, news: OpeningNews[], today: string) {
  const created = await prisma.notification.createManyAndReturn({
    data: news.map(({ area, ...n }) => ({ userId, actorId: userId, kind: "opening", key: `opening:${n.mountain}:${area}:${today}`, ...n })),
    skipDuplicates: true,
    select: { id: true, mountain: true, snowIn: true, key: true },
  });
  const areas = new Map(news.map((n) => [`opening:${n.mountain}:${n.area}:${today}`, n.area]));
  await pushMountain(userId, created, "opening", (m) => `/mountain/${m}/openings`, async (rest) => rest.map((n) => `${areas.get(n.key)} ${snowInches(n.snowIn)}″`));
}

/** Tells someone what we think will open. `key` makes sure it's said once. */
export async function announceCall(userId: string, call: { key: string; mountain: string; snowIn: number; action: string; detail: string }) {
  const created = await prisma.notification.createManyAndReturn({
    data: [{ userId, actorId: userId, kind: "call", ...call }],
    skipDuplicates: true,
    select: { id: true, mountain: true, snowIn: true },
  });
  await pushMountain(userId, created, "call", (m) => `/mountain/${m}/openings`, async () => []);
}

/** One notification on the phone for entries made together: the snowiest, then a few more by name. */
async function pushMountain<T extends { id: string; mountain: string | null; snowIn: number | null }>(userId: string, created: T[], thread: ActivityKind, url: (mountain: string) => string, also: (rest: T[]) => Promise<string[]>) {
  if (!created.length || !pushConfigured()) return;
  const [to, devices] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: RECIPIENT }),
    prisma.pushDevice.findMany({ where: { userId }, select: { token: true } }),
  ]);
  if (!devices.length) return;
  const [first, ...rest] = [...created].sort((a, b) => b.snowIn! - a.snowIn!);
  const [[top], badge, others] = await Promise.all([activity(to, { id: first.id }), unreadCount(to), also(rest.slice(0, 3))]);
  if (!top) return;
  await deliver(userId, devices, {
    id: top.id,
    title: `${top.who} ${top.action}`,
    body: `${top.detail}${others.length ? ` Also ${others.join(", ")}.` : ""}`,
    badge,
    thread,
    url: url(first.mountain!),
    sound: false,
    passive: false,
  });
}
