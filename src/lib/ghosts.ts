import "server-only";
import type { User } from "@/generated/prisma/client";
import { dayDetail, WITH_TRACK } from "./dayRecord";
import { prisma } from "./db";
import { mountainSlugForResort } from "./mountain/registry";
import { sliceTrackToSegment } from "./mountain/sliceRun";
import { canSeeDay, trackFor } from "./privacy";
import { parseSkierKit } from "./skierKit";
import { friendIds } from "./social";

/**
 * Loads a Friend-Only Run-Start Ghost Race: slices your run and a mutual friend's (or your own PR's)
 * run on the same mountain so both 3D skiers drop in side-by-side at elapsedS = 0.
 */
export async function loadGhostRace(dayId: string, mySegmentIndex: number, ghostRunId: string, me: User | null) {
  if (!me || !Number.isInteger(mySegmentIndex) || mySegmentIndex < 0) return null;
  const [myDay, ghostRun, friends] = await Promise.all([
    prisma.skiDay.findUnique({ where: { id: dayId }, include: { user: true }, omit: WITH_TRACK }),
    prisma.run.findUnique({ where: { id: ghostRunId }, include: { user: true, day: { include: { user: true }, omit: WITH_TRACK } } }),
    friendIds(me.id),
  ]);
  if (!myDay || !ghostRun) return null;
  const crew = new Set([me.id, ...friends]);
  if (!crew.has(myDay.userId) || !crew.has(ghostRun.userId)) return null;
  if (!(await canSeeDay(myDay, me)) || !(await canSeeDay(ghostRun.day, me))) return null;

  const [slug, ghostSlug] = await Promise.all([mountainSlugForResort(myDay.resortName), mountainSlugForResort(ghostRun.day.resortName)]);
  if (!slug || slug !== ghostSlug) return null;

  const myDetail = dayDetail(myDay);
  const ghostDetail = dayDetail(ghostRun.day);
  const mySeg = myDetail.segments[mySegmentIndex];
  const oppSeg = ghostDetail.segments[ghostRun.index];
  if (!mySeg || mySeg.kind !== "run" || !oppSeg || oppSeg.kind !== "run") return null;

  const mySliced = sliceTrackToSegment(trackFor(myDetail.track, myDay.user, me), mySeg);
  const oppSliced = sliceTrackToSegment(trackFor(ghostDetail.track, ghostRun.day.user, me), oppSeg);
  if (!mySliced || !oppSliced) return null;

  return {
    slug,
    trail: ghostRun.trail,
    myDay,
    myTrack: mySliced.track,
    mySegments: mySliced.segments,
    myDurationS: (mySeg.endT - mySeg.startT) / 1000,
    opponent: {
      runId: ghostRun.id,
      dayId: ghostRun.dayId,
      trail: ghostRun.trail,
      track: oppSliced.track,
      segments: oppSliced.segments,
      rider: { avatar: ghostRun.user.avatar, displayName: ghostRun.user.displayName, kit: parseSkierKit(ghostRun.user.kit) },
      durationS: ghostRun.durationS,
      maxSpeedMps: ghostRun.maxSpeedMps,
      localDate: ghostRun.day.localDate,
    },
  };
}
