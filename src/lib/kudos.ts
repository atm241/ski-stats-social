import "server-only";
import { announceKudos, retractKudos } from "./activity";
import { prisma } from "./db";
import { canSeeDay } from "./privacy";

export type KudosResult = { ok: true; liked: boolean; count: number } | { ok: false; status: 400 | 404; error: string };

/**
 * Give or take back 🔥 kudos on a ski day. `like` sets the state explicitly (idempotent, so a
 * double-tap can't flip it twice); omit it to toggle. Days the viewer can't see (private, friends-only,
 * blocked either way) answer 404 so their existence doesn't leak. You can't kudos your own day.
 */
export async function setDayKudos(userId: string, dayId: string, like?: boolean): Promise<KudosResult> {
  const day = await prisma.skiDay.findUnique({ where: { id: dayId }, select: { id: true, userId: true, visibility: true } });
  if (!day || !(await canSeeDay(day, { id: userId }))) return { ok: false, status: 404, error: "Day not found." };
  if (day.userId === userId) return { ok: false, status: 400, error: "You can't give kudos to your own day." };

  const liked = await prisma.$transaction(async (tx) => {
    if (like === true) {
      await tx.dayLike.createMany({ data: [{ userId, dayId }], skipDuplicates: true });
      return true;
    }
    const removed = await tx.dayLike.deleteMany({ where: { userId, dayId } });
    if (like === false || removed.count > 0) return false;
    // toggle with no existing like → create (skipDuplicates covers a concurrent insert)
    await tx.dayLike.createMany({ data: [{ userId, dayId }], skipDuplicates: true });
    return true;
  });
  if (liked) await announceKudos(userId, day);
  else await retractKudos(userId, dayId);
  const count = await prisma.dayLike.count({ where: { dayId } });
  return { ok: true, liked, count };
}
