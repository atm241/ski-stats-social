import { Play, Trophy, Upload } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { acceptInvite } from "@/app/actions";
import { Avatar } from "@/components/Avatar";
import { GetTheApp } from "@/components/GetTheApp";
import { currentUser } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { prisma } from "@/lib/db";
import { totals } from "@/lib/days";
import { feet } from "@/lib/format";
import { inviterFor } from "@/lib/people";
import { currentSeasonKey, seasonLabel } from "@/lib/season";
import { friendIds } from "@/lib/social";

/** What a friend sees when the link is texted to them. */
export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const inviter = await inviterFor((await params).code, await currentUser());
  return { title: inviter ? `${inviter.displayName} invited you to ski` : "Not found" };
}

/** Landing page for someone's invite link. Accepting makes you friends (you follow each other). */
export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const me = await currentUser();
  const inviter = await inviterFor(code, me);
  if (!inviter) notFound();
  if (me?.id === inviter.id) redirect("/people");
  const season = currentSeasonKey();
  const [already, publicDays] = await Promise.all([
    me ? friendIds(me.id).then((ids) => ids.includes(inviter.id)) : Promise.resolve(false),
    prisma.skiDay.findMany({
      where: { userId: inviter.id, visibility: "public", flagged: false },
      select: { seasonKey: true, verticalM: true, uphillM: true, localDate: true, resortId: true, kind: true, distanceM: true, skiTimeS: true },
    }),
  ]);
  const seasonDays = publicDays.filter((d) => d.seasonKey === season);
  const shownDays = seasonDays.length > 0 ? seasonDays : publicDays;
  const stats = totals(shownDays);
  const statsHeading = seasonDays.length > 0 ? `${seasonLabel(season)} season` : "Lifetime public stats";
  const firstName = inviter.displayName.split(" ")[0];

  return (
    <div className="mx-auto max-w-md pt-8 sm:pt-12">
      <div className="card p-6 sm:p-7">
        <div className="space-y-6">
          <div className="flex flex-col items-center text-center">
            <Avatar user={inviter} size={72} />
            <h1 className="mt-4 text-2xl font-bold tracking-tight">{inviter.displayName} invited you to ski on {APP_NAME}</h1>
            <p className="mt-1 text-xs text-ink-faint">@{inviter.username}</p>
          </div>

          {stats.days > 0 && (
            <div className="card-raised p-3.5">
              <div className="label mb-2 text-center text-ink-faint">{statsHeading}</div>
              <div className="grid grid-cols-3 divide-x divide-line text-center">
                <div className="px-2">
                  <div className="num text-base font-bold text-vert">{feet(stats.verticalM)}</div>
                  <div className="text-xs text-ink-soft">ft vert</div>
                </div>
                <div className="px-2">
                  <div className="num text-base font-bold text-ink">{stats.days}</div>
                  <div className="text-xs text-ink-soft">{stats.days === 1 ? "day" : "days"}</div>
                </div>
                <div className="px-2">
                  <div className="num text-base font-bold text-ink">{stats.resorts}</div>
                  <div className="text-xs text-ink-soft">{stats.resorts === 1 ? "resort" : "resorts"}</div>
                </div>
              </div>
            </div>
          )}

          <ul className="space-y-2.5 text-sm text-ink-soft">
            <li className="flex items-start gap-2.5">
              <Upload size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
              <span>
                <span className="font-medium text-ink">Import in 30 seconds:</span> drop existing days from Slopes, Garmin, Strava, or Apple Health GPX.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Play size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
              <span>
                <span className="font-medium text-ink">3D replays &amp; share cards:</span> run-by-run named trails, elevation maps, and Instagram-ready recaps.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Trophy size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden />
              <span>
                <span className="font-medium text-ink">Friends board &amp; ski-with matching:</span> compare vertical with {firstName} and auto-tag days you share on the mountain.
              </span>
            </li>
          </ul>

          <div className="space-y-2.5 pt-1 text-center">
            {!me ? (
              <>
                <Link href={`/login?next=${encodeURIComponent(`/invite/${code}`)}`} className="btn-primary w-full py-2.5! font-semibold">
                  Sign in to add {firstName}
                </Link>
                <p className="text-xs text-ink-faint">No password needed — we&apos;ll email you a 1-tap sign-in link and bring you right back here.</p>
              </>
            ) : already ? (
              <Link href={`/u/${inviter.username}`} className="btn-ghost w-full">
                You&apos;re already friends · See {firstName}&apos;s days
              </Link>
            ) : (
              <form action={acceptInvite.bind(null, code)}>
                <button className="btn-primary w-full py-2.5! font-semibold">Add {firstName} as a friend</button>
              </form>
            )}
          </div>
          <GetTheApp />
        </div>
      </div>
    </div>
  );
}
