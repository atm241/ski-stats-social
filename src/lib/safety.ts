import "server-only";
import { prisma } from "./db";
import { isReportReason, isReportTarget, MAX_REPORT_DETAILS, type ReportTargetType } from "./safetyShared";

/**
 * Everyone whose profile and posts `userId` must not see: people they blocked, people who blocked
 * them, and suspended accounts. Signed-out visitors only miss suspended accounts.
 */
export async function hiddenUserIds(userId: string | null | undefined): Promise<Set<string>> {
  const [suspended, blocks] = await Promise.all([
    prisma.user.findMany({ where: { suspendedAt: { not: null } }, select: { id: true } }),
    userId
      ? prisma.userBlock.findMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] }, select: { blockerId: true, blockedId: true } })
      : [],
  ]);
  return new Set([...suspended.map((u) => u.id), ...blocks.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId))]);
}

/** Blocks a user by username and severs any follow links between the two accounts. */
export async function blockUserByUsername(blockerId: string, username: string) {
  const target = await prisma.user.findUnique({ where: { username: username.trim().toLowerCase() }, select: { id: true, username: true } });
  if (!target) return { ok: false as const, error: "User not found." };
  if (target.id === blockerId) return { ok: false as const, error: "You cannot block yourself." };

  await prisma.$transaction([
    prisma.userBlock.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId: target.id } },
      create: { blockerId, blockedId: target.id },
      update: {},
    }),
    prisma.follow.deleteMany({
      where: {
        OR: [
          { followerId: blockerId, followingId: target.id },
          { followerId: target.id, followingId: blockerId },
        ],
      },
    }),
    prisma.notification.deleteMany({
      where: {
        kind: "follow",
        OR: [
          { userId: blockerId, actorId: target.id },
          { userId: target.id, actorId: blockerId },
        ],
      },
    }),
  ]);
  return { ok: true as const, blockedId: target.id, username: target.username };
}

export async function unblockUserByUsername(blockerId: string, username: string) {
  const target = await prisma.user.findUnique({ where: { username: username.trim().toLowerCase() }, select: { id: true } });
  if (!target) return false;
  await prisma.userBlock.deleteMany({ where: { blockerId, blockedId: target.id } });
  return true;
}

/** The people `blockerId` blocked, latest first. Never who blocked them. */
export async function listBlockedUsers(blockerId: string) {
  const rows = await prisma.userBlock.findMany({
    where: { blockerId },
    orderBy: { createdAt: "desc" },
    include: { blocked: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });
  return rows.map((r) => r.blocked);
}

/** Whether `me` blocked this username (so their profile can offer to undo it). */
export async function hasBlocked(me: { id: string } | null, username: string) {
  return !!me && !!(await prisma.userBlock.findFirst({ where: { blockerId: me.id, blocked: { username } }, select: { blockerId: true } }));
}

type Reported = { id: string; ownerId: string; text: string | null };
const join = (...parts: (string | null)[]) => parts.filter(Boolean).join("\n") || null;

/** Finds what's being reported: whose it is and what it says right now. People may be named by username. */
const FIND: Record<ReportTargetType, (id: string) => Promise<Reported | null>> = {
  user: async (id) => {
    const u = await prisma.user.findFirst({ where: { OR: [{ id }, { username: id.toLowerCase() }] }, select: { id: true, username: true, displayName: true } });
    return u && { id: u.id, ownerId: u.id, text: `${u.displayName} (@${u.username})` };
  },
  day: async (id) => {
    const d = await prisma.skiDay.findUnique({ where: { id }, select: { userId: true, caption: true } });
    return d && { id, ownerId: d.userId, text: d.caption };
  },
  comment: async (id) => {
    const c = await prisma.comment.findUnique({ where: { id }, select: { userId: true, body: true } });
    return c && { id, ownerId: c.userId, text: c.body };
  },
  pin: async (id) => {
    const p = await prisma.mountainStoryPin.findUnique({ where: { id }, select: { userId: true, title: true, body: true } });
    return p && { id, ownerId: p.userId, text: join(p.title, p.body) };
  },
  pulse: async (id) => {
    const p = await prisma.conditionPulse.findUnique({ where: { id }, select: { userId: true, zone: true, notes: true } });
    return p && { id, ownerId: p.userId, text: join(p.zone, p.notes) };
  },
  line: async (id) => {
    const l = await prisma.lineCard.findUnique({ where: { id }, select: { userId: true, name: true, notes: true } });
    return l && { id, ownerId: l.userId, text: join(l.name, l.notes) };
  },
  tour: async (id) => {
    const t = await prisma.tourPlan.findUnique({ where: { id }, select: { userId: true, name: true, notes: true } });
    return t && { id, ownerId: t.userId, text: join(t.name, t.notes) };
  },
  trip: async (id) => {
    const t = await prisma.trip.findUnique({ where: { id }, select: { userId: true, title: true, notes: true } });
    return t && { id, ownerId: t.userId, text: join(t.title, t.notes) };
  },
  challenge: async (id) => {
    const c = await prisma.challenge.findUnique({ where: { id }, select: { creatorId: true, title: true, description: true } });
    return c && { id, ownerId: c.creatorId, text: join(c.title, c.description) };
  },
  poll: async (id) => {
    const p = await prisma.tripPoll.findUnique({ where: { id }, select: { hostId: true, title: true, notes: true } });
    return p && { id, ownerId: p.hostId, text: join(p.title, p.notes) };
  },
};

export async function createContentReport(reporterId: string, input: { targetType: unknown; targetId: unknown; reason: unknown; details?: unknown }) {
  if (!isReportTarget(input.targetType)) return { ok: false as const, error: "Invalid report target type." };
  const targetType = input.targetType;
  const target = await FIND[targetType](String(input.targetId ?? "").trim().slice(0, 120));
  if (!target) return { ok: false as const, error: "That's already gone." };
  if (target.ownerId === reporterId) return { ok: false as const, error: "You can't report yourself." };
  const reason = isReportReason(input.reason) ? input.reason : "other";
  const details = typeof input.details === "string" ? input.details.trim().slice(0, MAX_REPORT_DETAILS) || null : null;

  const same = { reporterId, targetType, targetId: target.id, status: "open" };
  const earlier = await prisma.contentReport.findFirst({ where: same, select: { id: true } });
  const data = { reason, details, snapshot: target.text, targetUserId: target.ownerId };
  // reporting the same thing twice updates the first report
  const row = earlier
    ? await prisma.contentReport.update({ where: { id: earlier.id }, data, select: { id: true } })
    : await prisma.contentReport.create({ data: { ...same, ...data }, select: { id: true } });
  return { ok: true as const, id: row.id, isNew: !earlier };
}
