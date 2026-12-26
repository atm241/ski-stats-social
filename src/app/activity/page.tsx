import { Snowflake } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { activity } from "@/lib/activity";
import { shortAgo } from "@/lib/activityShared";
import { requireUser } from "@/lib/auth";
import { MarkSeen } from "./MarkSeen";

export const metadata = { title: "Activity" };

/** Friends' new days, comments and kudos on yours, new followers, and snow and rope drops at your favorite mountains. */
export default async function ActivityPage() {
  const me = await requireUser();
  const items = await activity(me);
  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex items-end justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Activity</h1>
        <Link href="/settings?section=notifications" className="text-sm text-ink-soft hover:text-ink">
          Notification settings
        </Link>
      </div>
      {items.length ? (
        <>
          {items[0].unread && <MarkSeen at={items[0].at} />}
          <ul className="card divide-y divide-line overflow-hidden">
            {items.map((n) => (
              <li key={n.id}>
                <Link href={n.mountain ? `/mountains/${n.mountain}#${n.kind === "opening" ? "openings" : "forecast"}` : n.dayId ? `/days/${n.dayId}` : `/u/${n.user.username}`} className="flex items-start gap-3 px-4 py-3.5 hover:bg-raised">
                  {n.mountain ? (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-raised text-vert">
                      <Snowflake size={18} aria-hidden />
                    </span>
                  ) : (
                    <Avatar user={n.user} size={36} />
                  )}
                  <div className="min-w-0 flex-1 text-[15px]">
                    <p>
                      {n.unread && <span className="sr-only">New: </span>}
                      <span className="font-semibold">{n.who}</span> {n.action}
                    </p>
                    {n.detail && <p className="mt-0.5 line-clamp-2 text-sm break-words text-ink-soft">{n.detail}</p>}
                  </div>
                  <span className="mt-0.5 flex shrink-0 items-center gap-2">
                    {n.unread && <span aria-hidden className="h-2 w-2 rounded-full bg-accent" />}
                    <time className="num text-xs text-ink-soft" dateTime={new Date(n.at).toISOString()}>
                      {shortAgo(n.at)}
                    </time>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="card space-y-3 p-6 text-sm">
          <p className="text-ink-soft">Nothing yet. Friends&apos; new days, and comments and kudos on yours, show up here.</p>
          <Link href="/people" className="btn-ghost">
            Find friends
          </Link>
        </div>
      )}
    </div>
  );
}
