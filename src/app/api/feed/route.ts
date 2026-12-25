import { NextResponse } from "next/server";
import { unreadCount } from "@/lib/activity";
import { apiDay, apiPhoto, apiUser, caller } from "@/lib/api";
import type { ApiFeed } from "@/lib/apiTypes";
import { prisma } from "@/lib/db";
import { pushConfigured } from "@/lib/push";
import { daySocial, feedDays } from "@/lib/views";

export async function GET(req: Request) {
  const me = await caller(req);
  const { days, everyone } = await feedDays(me, 30);
  const social = await daySocial(days, me);
  const hasDays = me ? (await prisma.skiDay.findFirst({ where: { userId: me.id }, select: { id: true } })) !== null : false;
  const body: ApiFeed = {
    me: me ? apiUser(me) : null,
    unread: me ? await unreadCount(me) : undefined,
    everyone,
    hasDays,
    offerPush: !everyone && pushConfigured(),
    days: await Promise.all(
      days.map(async (d) => {
        const s = social.get(d.id);
        return { ...(await apiDay(d)), photos: s?.photos.map(apiPhoto), kudos: s?.kudos, commentCount: s?.commentCount };
      }),
    ),
  };
  return NextResponse.json(body);
}
