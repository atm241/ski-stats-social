import "server-only";
import { prisma } from "./db";

export const REPORT_TARGETS = ["user", "day", "comment", "pin"] as const;
export type ReportTargetType = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = ["spam", "abuse", "harassment", "fake_stats", "inappropriate", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Mutual block set: anyone `userId` blocked OR anyone who blocked `userId`. */
export async function blockedUserIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.userBlock.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  });
  const out = new Set<string>();
  for (const r of rows) {
    if (r.blockerId !== userId) out.add(r.blockerId);
    if (r.blockedId !== userId) out.add(r.blockedId);
  }
  return out;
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
  ]);
  return { ok: true as const, blockedId: target.id, username: target.username };
}

export async function unblockUserByUsername(blockerId: string, username: string) {
  const target = await prisma.user.findUnique({ where: { username: username.trim().toLowerCase() }, select: { id: true } });
  if (!target) return false;
  await prisma.userBlock.deleteMany({ where: { blockerId, blockedId: target.id } });
  return true;
}

export async function listBlockedUsers(blockerId: string) {
  const rows = await prisma.userBlock.findMany({
    where: { blockerId },
    orderBy: { createdAt: "desc" },
    include: { blocked: { select: { id: true, username: true, displayName: true, avatar: true, color: true, avatarUpdatedAt: true } } },
  });
  return rows.map((r) => ({ ...r.blocked, blockedAt: r.createdAt.toISOString() }));
}

export async function createContentReport(
  reporterId: string,
  input: { targetType: string; targetId: string; reason: string; details?: string | null },
) {
  const targetType = (REPORT_TARGETS as readonly string[]).includes(input.targetType) ? (input.targetType as ReportTargetType) : null;
  if (!targetType) return { ok: false as const, error: "Invalid report target type." };
  const targetId = input.targetId.trim().slice(0, 120);
  if (!targetId) return { ok: false as const, error: "Missing target ID." };
  const reason = (REPORT_REASONS as readonly string[]).includes(input.reason) ? (input.reason as ReportReason) : "other";
  const details = input.details?.trim().slice(0, 500) || null;

  const row = await prisma.contentReport.create({
    data: { reporterId, targetType, targetId, reason, details },
    select: { id: true, createdAt: true },
  });
  return { ok: true as const, id: row.id };
}
