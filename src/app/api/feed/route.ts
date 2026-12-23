import { NextResponse } from "next/server";
import { apiDay, apiPhoto, apiUser, caller } from "@/lib/api";
import type { ApiFeed } from "@/lib/apiTypes";
import { daySocial, feedDays } from "@/lib/views";

export async function GET(req: Request) {
  const me = await caller(req);
  const { days } = await feedDays(me, 30);
  const social = await daySocial(days, me);
  const body: ApiFeed = {
    me: me ? apiUser(me) : null,
    days: await Promise.all(
      days.map(async (d) => {
        const s = social.get(d.id);
        return { ...(await apiDay(d)), photos: s?.photos.map(apiPhoto), kudos: s?.kudos, commentCount: s?.commentCount };
      }),
    ),
  };
  return NextResponse.json(body);
}
