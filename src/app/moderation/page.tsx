import Link from "next/link";
import { notFound } from "next/navigation";
import { resolveReportAction, restoreUserAction } from "@/app/actions";
import { Avatar } from "@/components/Avatar";
import { SectionTitle } from "@/components/ui";
import { currentUser } from "@/lib/auth";
import { isModerator, type OpenReport, openReports, suspendedUsers } from "@/lib/moderation";
import { isReportReason, REPORT_REASON_LABEL, REPORT_TARGET_LABEL } from "@/lib/safetyShared";

export const metadata = { title: "Reports", robots: { index: false } };

const when = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** Where moderators (ADMIN_EMAILS) work through what people reported. Everyone else gets a 404. */
export default async function ModerationPage() {
  if (!isModerator(await currentUser())) notFound();
  const [reports, suspended] = await Promise.all([openReports(), suspendedUsers()]);
  return (
    <div className="max-w-3xl space-y-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Reports</h1>
        <p className="mt-1 text-sm text-ink-soft">Oldest first. The community rules say you aim to review these within 24 hours.</p>
      </header>

      {reports.length ? (
        <ul className="space-y-4">
          {reports.map((r) => (
            <ReportCard key={r.id} report={r} />
          ))}
        </ul>
      ) : (
        <p className="card p-6 text-center text-sm text-ink-soft">Nothing to review.</p>
      )}

      {suspended.length > 0 && (
        <section>
          <SectionTitle right={<span className="num">{suspended.length}</span>}>Suspended accounts</SectionTitle>
          <ul className="card divide-y divide-line overflow-hidden">
            {suspended.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{u.displayName}</span> <span className="text-ink-soft">@{u.username}</span>
                </span>
                <form action={restoreUserAction.bind(null, u.id)}>
                  <button className="btn-ghost">Restore</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ReportCard({ report: r }: { report: OpenReport }) {
  const what = REPORT_TARGET_LABEL[r.targetType] ?? r.targetType;
  const keepsStats = r.targetType === "day" || r.targetType === "trip";
  return (
    <li className="card space-y-4 p-5 text-sm">
      <div className="flex items-center gap-3">
        {r.targetUser && <Avatar user={r.targetUser} size={34} />}
        <div className="min-w-0 flex-1">
          <div className="font-medium first-letter:uppercase">
            {r.targetType === "user" ? "Account: " : `${what} by `}
            {r.targetUser ? r.targetUser.displayName : "a deleted account"}
          </div>
          {r.targetUser && <div className="text-xs text-ink-soft">@{r.targetUser.username}</div>}
        </div>
        {r.link && (
          <Link href={r.link} className="shrink-0 text-accent hover:text-accent-strong">
            Open it
          </Link>
        )}
      </div>

      {r.snapshot && r.targetType !== "user" && <blockquote className="card-raised px-4 py-3 whitespace-pre-wrap">{r.snapshot}</blockquote>}
      {r.photoIds.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {r.photoIds.map((id) => (
            // eslint-disable-next-line @next/next/no-img-element -- served by our own API, already resized
            <img key={id} src={`/api/photos/${id}`} alt="Photo on the reported day" className="h-32 rounded-lg border border-line" />
          ))}
        </div>
      )}

      <ul className="space-y-1.5 text-ink-soft">
        {r.reports.map((x) => (
          <li key={x.id}>
            <span className="text-ink">{isReportReason(x.reason) ? REPORT_REASON_LABEL[x.reason] : x.reason}</span> · @{x.reporter}, {when(x.createdAt)}
            {x.details && <span className="block">&ldquo;{x.details}&rdquo;</span>}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        {r.targetType !== "user" && <Act id={r.id} action="remove" label={r.targetType === "day" ? "Remove photos and caption" : keepsStats ? "Clear title and notes" : `Delete ${what}`} />}
        {r.targetType === "day" && <Act id={r.id} action="unrank" label="Take off leaderboards" />}
        {r.targetUser && !r.targetUser.suspendedAt && <Act id={r.id} action="suspend" label={`Suspend @${r.targetUser.username}`} />}
        <Act id={r.id} action="dismiss" label="No action needed" />
      </div>
    </li>
  );
}

function Act({ id, action, label }: { id: string; action: string; label: string }) {
  return (
    <form action={resolveReportAction.bind(null, id, action)}>
      <button className="btn-ghost">{label}</button>
    </form>
  );
}
