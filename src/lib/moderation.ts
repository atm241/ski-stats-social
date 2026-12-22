import "server-only";
import type { User } from "@/generated/prisma/client";
import { APP_NAME } from "./brand";
import { refreshSeasonTotal } from "./days";
import { prisma } from "./db";
import { sendEmail } from "./email";
import { appUrl } from "./magicLink";
import { isReportReason, isReportTarget, type ModerationAction, REPORT_REASON_LABEL, REPORT_TARGET_LABEL, type ReportTargetType } from "./safetyShared";

/**
 * Handling reports. Moderators are the accounts whose sign-in email is listed in ADMIN_EMAILS;
 * signing in proves they own the address, so there's no role to grant or steal in the database.
 */

const moderatorEmails = () => (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);

export const isModerator = (user: Pick<User, "email"> | null): boolean => !!user?.email && moderatorEmails().includes(user.email);

export const openReportCount = () => prisma.contentReport.count({ where: { status: "open" } });

/** Moderators can look at a day's photos while a report about it is open, whoever it's shared with. */
export const isReportedDay = async (dayId: string) => (await prisma.contentReport.count({ where: { targetType: "day", targetId: dayId, status: "open" } })) > 0;

/** Emails every moderator about a new report. */
export async function notifyModerators(reportId: string) {
  const r = await prisma.contentReport.findUnique({ where: { id: reportId }, include: { targetUser: { select: { username: true } } } });
  if (!r) return;
  const what = isReportTarget(r.targetType) ? REPORT_TARGET_LABEL[r.targetType] : r.targetType;
  const why = isReportReason(r.reason) ? REPORT_REASON_LABEL[r.reason] : r.reason;
  await Promise.all(
    moderatorEmails().map((to) =>
      sendEmail({
        to,
        subject: `${APP_NAME}: new report (${what})`,
        text: `Reported: ${what}, @${r.targetUser?.username ?? "unknown"}\nReason: ${why}\n\nReview it: ${appUrl()}/moderation`,
      }),
    ),
  );
}

/** Where a moderator can look at the reported thing in context, if it has a page. */
async function linkFor(type: string, id: string, username: string | undefined): Promise<string | null> {
  if (type === "day") return `/days/${id}`;
  if (type === "trip") return `/trips/${id}`;
  if (type === "comment") {
    const c = await prisma.comment.findUnique({ where: { id }, select: { dayId: true } });
    return c && `/days/${c.dayId}`;
  }
  return type === "user" && username ? `/u/${username}` : null;
}

/** Open reports, oldest first, one entry per reported thing. */
export async function openReports() {
  const rows = await prisma.contentReport.findMany({
    where: { status: "open" },
    orderBy: { createdAt: "asc" },
    include: { reporter: { select: { username: true } }, targetUser: { select: { id: true, username: true, displayName: true, color: true, avatarUpdatedAt: true, suspendedAt: true } } },
    take: 200,
  });
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${r.targetType}:${r.targetId}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return Promise.all(
    [...groups.values()].map(async (reports) => {
      const { id, targetType, targetId, targetUser } = reports[0];
      const [link, photos] = await Promise.all([
        linkFor(targetType, targetId, targetUser?.username),
        targetType === "day" ? prisma.dayPhoto.findMany({ where: { dayId: targetId }, select: { id: true }, orderBy: { createdAt: "asc" } }) : [],
      ]);
      return {
        id,
        targetType: targetType as ReportTargetType,
        targetUser,
        snapshot: reports[reports.length - 1].snapshot,
        link,
        photoIds: photos.map((p) => p.id),
        reports: reports.map((r) => ({ id: r.id, reason: r.reason, details: r.details, createdAt: r.createdAt, reporter: r.reporter.username })),
      };
    }),
  );
}

export type OpenReport = Awaited<ReturnType<typeof openReports>>[number];

/** Takes the reported content down. Ski days and trips keep their stats and lose what the owner added. */
const REMOVE: Partial<Record<ReportTargetType, (id: string) => Promise<unknown>>> = {
  day: (id) => prisma.$transaction([prisma.dayPhoto.deleteMany({ where: { dayId: id } }), prisma.skiDay.updateMany({ where: { id }, data: { caption: null } })]),
  trip: (id) => prisma.trip.updateMany({ where: { id }, data: { title: "Ski trip", notes: null } }),
  comment: (id) => prisma.comment.deleteMany({ where: { id } }),
  pin: (id) => prisma.mountainStoryPin.deleteMany({ where: { id } }),
  pulse: (id) => prisma.conditionPulse.deleteMany({ where: { id } }),
  line: (id) => prisma.lineCard.deleteMany({ where: { id } }),
  tour: (id) => prisma.tourPlan.deleteMany({ where: { id } }),
  challenge: (id) => prisma.challenge.deleteMany({ where: { id } }),
  poll: (id) => prisma.tripPoll.deleteMany({ where: { id } }),
};

const UNRANKED_REASON = "Taken off the leaderboards after a review by Gapr.";

/** Flags a day like the automatic cheat checks do: it stays in the logbook but stops counting. */
async function unrankDay(id: string) {
  await prisma.$transaction(async (tx) => {
    const day = await tx.skiDay.findUnique({ where: { id }, select: { userId: true, seasonKey: true, flagReasons: true } });
    if (!day) return;
    const reasons = new Set([...(day.flagReasons ? (JSON.parse(day.flagReasons) as string[]) : []), UNRANKED_REASON]);
    await tx.skiDay.update({ where: { id }, data: { flagged: true, flagReasons: JSON.stringify([...reasons]) } });
    await tx.run.updateMany({ where: { dayId: id }, data: { flagged: true } });
    await tx.runTrail.updateMany({ where: { run: { dayId: id } }, data: { flagged: true } });
    await tx.liftRide.updateMany({ where: { dayId: id }, data: { flagged: true } });
    await refreshSeasonTotal(day.userId, day.seasonKey, tx);
  });
}

/**
 * Acts on a report and closes every open report it settles: all of them about the same thing, or
 * about the same person when their account is suspended. False if the action doesn't fit the report.
 */
export async function resolveReport(reportId: string, action: ModerationAction): Promise<boolean> {
  const r = await prisma.contentReport.findUnique({ where: { id: reportId }, include: { targetUser: true } });
  if (!r || r.status !== "open" || !isReportTarget(r.targetType)) return false;

  if (action === "remove") {
    const remove = REMOVE[r.targetType];
    if (!remove) return false;
    await remove(r.targetId);
  } else if (action === "unrank") {
    if (r.targetType !== "day") return false;
    await unrankDay(r.targetId);
  } else if (action === "suspend") {
    if (!r.targetUser || isModerator(r.targetUser)) return false;
    await prisma.user.update({ where: { id: r.targetUser.id }, data: { suspendedAt: new Date() } });
  }

  await prisma.contentReport.updateMany({
    where: { status: "open", ...(action === "suspend" ? { targetUserId: r.targetUserId } : { targetType: r.targetType, targetId: r.targetId }) },
    data: { status: "resolved", resolution: action, resolvedAt: new Date() },
  });
  return true;
}

export const suspendedUsers = () =>
  prisma.user.findMany({ where: { suspendedAt: { not: null } }, orderBy: { suspendedAt: "desc" }, select: { id: true, username: true, displayName: true, color: true, suspendedAt: true } });

export const restoreUser = (id: string) => prisma.user.updateMany({ where: { id }, data: { suspendedAt: null } });
