import Link from "next/link";
import { connection } from "next/server";
import { SectionTabs } from "@/components/SectionTabs";
import { SectionTitle } from "@/components/ui";
import { currentUser } from "@/lib/auth";
import { runCatalog } from "@/lib/completion";
import { favoriteMountains } from "@/lib/favorites";
import { prettyDate } from "@/lib/format";
import { listMountains, loadMountain } from "@/lib/mountain/registry";
import { userQuiver } from "@/lib/quiver";
import { type CallView, type PastCall, ropeCalls } from "@/lib/ropeCalls";
import { BY_HOUR, percent, type Scorecard, skisFor, widthFor, ZONE_RUNS } from "@/lib/ropeCallsShared";
import { FEEDS } from "@/lib/runOpenings";
import { runWatches } from "@/lib/runWatches";
import { snowReport } from "@/lib/snowReport";
import { snowInches, weekday } from "@/lib/snowReportShared";
import { RunWatches } from "./RunWatches";

export const metadata = { title: "Rope drops" };

/** Where someone without favorites most likely wants to watch a run. */
const WATCH_FIRST = ["deer-valley", "brighton-solitude", "snowbird-alta"];
/** A pick under this isn't one. */
const PICK_MIN = 0.2;
/** The rest share one line. */
const listed = (c: CallView) => c.chance >= 0.075;
const ELSEWHERE_ROWS = 5;
const SNOW_WAIT_MS = 1000;
/** Less new snow than this doesn't change which skis to bring. */
const SKIS_MIN_IN = 3;

export default async function RopeDropsPage() {
  await connection();
  const me = await currentUser();
  const [{ days, score, past }, watches, quiver, favorites, mountains, snow] = await Promise.all([ropeCalls(), runWatches(me), me ? userQuiver(me.id) : [], me ? favoriteMountains(me.id) : [], listMountains(), snowReport(SNOW_WAIT_MS)]);

  const all = days.flatMap((d) => d.calls);
  const pick = all.reduce<CallView | null>((best, c) => (best && best.chance >= c.chance ? best : c), null);
  // the form needs run names: only for the mountains most likely to be picked
  const forWatching = [...new Set([...favorites, ...WATCH_FIRST])].slice(0, 8);
  const runs = me
    ? await Promise.all(
        forWatching.flatMap((slug) => mountains.find((m) => m.slug === slug) ?? []).map(async (m) => ({ slug: m.slug, name: m.name, runs: [...runCatalog(await loadMountain(m.slug))].map(([name, difficulty]) => ({ name, difficulty })) })),
      )
    : [];

  // no odds for these, but enough to weigh them against a call
  const elsewhere = [...new Set([...favorites, ...WATCH_FIRST])]
    .filter((slug) => !FEEDS[slug])
    .slice(0, ELSEWHERE_ROWS)
    .flatMap((slug) => {
      const m = mountains.find((x) => x.slug === slug);
      const ahead = snow?.mountains.find((x) => x.slug === slug)?.days ?? [];
      if (!m || ahead.length < 3) return [];
      const mornings = [1, 2].map((n) => ({ date: ahead[n].date, snowIn: ahead.slice(0, n).reduce<number | null>((sum, d) => (sum == null || d.snowIn == null ? null : sum + d.snowIn), 0) }));
      return [{ slug, name: m.name, mornings }];
    });

  return (
    <div className="space-y-8">
      <div className="space-y-6">
        <h1 className="text-3xl font-bold tracking-tight">Mountains</h1>
        <SectionTabs section="mountains" current="/mountains/rope-drops" />
      </div>

      {!days.length ? (
        <p className="card px-4 py-3.5 text-sm text-ink-soft">No calls right now. They&apos;re made after 8 PM each evening for the next two mornings, whenever part of Copper or Snowbird has been closed all day.</p>
      ) : (
        <>
          {pick && pick.chance >= PICK_MIN ? (
            <Pick call={pick} skis={pick.snowIn >= SKIS_MIN_IN ? (skisFor(quiver, pick.snowIn)?.name ?? null) : null} />
          ) : (
            <p className="text-[15px]">
              <span className="font-semibold">Nothing big looks likely to open.</span> <span className="text-ink-soft">Every closed area is under 20% for the next two mornings.</span>
            </p>
          )}
          <div className="grid gap-6 lg:grid-cols-2">
            {days.map((d) => (
              <section key={d.date}>
                <SectionTitle right={`chance by ${BY_HOUR} AM`}>{prettyDate(d.date, { weekday: "long", month: "short", day: "numeric" })}</SectionTitle>
                <ul className="card divide-y divide-line overflow-hidden">
                  {d.calls.filter(listed).map((c) => (
                    <li key={`${c.mountain}-${c.area}`}>
                      <Link href={`/mountains/${c.mountain}#openings`} className="flex items-start gap-4 px-4 py-3.5 hover:bg-raised">
                        <div className="min-w-0 flex-1">
                          <p className="text-[15px]">
                            <span className="font-semibold">{c.area}</span> <span className="text-sm text-ink-soft">{c.name}</span>
                          </p>
                          <p className="mt-0.5 text-sm text-ink-soft">{why(c)}</p>
                        </div>
                        <span className={`num shrink-0 text-lg font-semibold ${c.chance >= PICK_MIN ? "text-vert" : "text-ink-soft"}`}>{percent(c.chance)}</span>
                      </Link>
                    </li>
                  ))}
                  {d.calls.some((c) => !listed(c)) && (
                    <li className="flex items-start gap-4 px-4 py-3.5 text-sm text-ink-soft">
                      <span className="min-w-0 flex-1">
                        {d.calls
                          .filter((c) => !listed(c))
                          .map((c) => `${c.area} (${c.name})`)
                          .join(", ")}
                      </span>
                      <span className="shrink-0">5% or less</span>
                    </li>
                  )}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}

      {elsewhere.length > 0 && (
        <section>
          <SectionTitle right="new snow by morning">Where we can&apos;t see what&apos;s open</SectionTitle>
          <ul className="card divide-y divide-line overflow-hidden">
            {elsewhere.map((m) => (
              <li key={m.slug}>
                <Link href={`/mountains/${m.slug}#forecast`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3.5 text-[15px] hover:bg-raised">
                  <span className="min-w-0 flex-1 font-semibold">{m.name}</span>
                  {m.mornings.map((d) => (
                    <span key={d.date} className="text-sm text-ink-soft">
                      {weekday(d.date).slice(0, 3)} <span className="num font-semibold text-ink">{snowInches(d.snowIn)}″</span>
                    </span>
                  ))}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <RunWatches watches={watches} mountains={runs} signedIn={!!me} />

      <Record score={score} past={past} />

      <details className="text-sm text-ink-soft">
        <summary className="tap cursor-pointer font-medium text-ink">How these calls are made</summary>
        <div className="mt-2 max-w-2xl space-y-2 leading-relaxed">
          <p>
            A call says {ZONE_RUNS} or more runs in one area, closed all the day before, will be open by {BY_HOUR} AM. It weighs how long they&apos;ve been closed, whether the resort lists them as expected to open, snow since they closed, and snow and wind overnight. The starting weights are a judgment, and results shift them as they come in.
          </p>
          <p>
            Calls cover {Object.values(FEEDS).length} mountains, Copper and Snowbird, because their reports can be read by software. Alta, Brighton, Solitude and Deer Valley don&apos;t allow that, so there we can only watch the weather. A call is never changed after it&apos;s made. It&apos;s left out of the record only if we weren&apos;t able to check that morning.
          </p>
          <p>An area being open doesn&apos;t make it safe. Follow the resort&apos;s signs and ski patrol.</p>
        </div>
      </details>
    </div>
  );
}

function why(c: CallView): string {
  const parts = [`${c.closedRuns} runs closed`];
  if (c.expected) parts.push(`${c.expected} expected to open`);
  parts.push(`${snowInches(c.snowIn)}″ of new snow on them`);
  if (c.stormIn >= 1) parts.push(`${snowInches(c.stormIn)}″ overnight`);
  parts.push(`gusts to ${Math.round(c.gustMph)} mph`);
  return parts.join(" · ");
}

function Pick({ call: c, skis }: { call: CallView; skis: string | null }) {
  return (
    <section aria-label="Best bet" className="card flex items-center gap-6 p-5">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="label">Best bet</p>
        <p className="text-xl font-bold tracking-tight">
          {c.name}, {weekday(c.date)}
        </p>
        <p className="text-sm text-ink-soft">
          {c.area} may open by {BY_HOUR} AM with about {snowInches(c.snowIn)}″ of new snow.
          {c.snowIn >= SKIS_MIN_IN && (skis ? ` Bring your ${skis}.` : ` Bring skis around ${widthFor(c.snowIn)} mm wide.`)}
        </p>
      </div>
      <p className="num shrink-0 text-4xl font-bold text-vert">{percent(c.chance)}</p>
    </section>
  );
}

const VERDICT = {
  better: "So far these calls beat guessing the average every time.",
  same: "So far these calls are no better than guessing the average every time.",
  worse: "So far these calls are worse than guessing the average every time. Don't plan a day around them.",
};
const pct = (x: number) => `${Math.round(x * 100)}%`;

function Record({ score, past }: { score: Scorecard; past: PastCall[] }) {
  return (
    <section>
      <SectionTitle right={score.calls > 0 && <span className="num">{score.calls} calls checked</span>}>How the calls have done</SectionTitle>
      {!score.calls ? (
        <p className="card px-4 py-3.5 text-sm text-ink-soft">No results yet. Each call is checked against the resort&apos;s own report after {BY_HOUR} AM that day, and the score shows here.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">{score.verdict ? VERDICT[score.verdict] : "Too early to say if they're any good. It takes at least 50 calls and 10 openings."}</p>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="card overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-ink-soft">
                  <th className="px-4 py-2.5 font-medium">We said</th>
                  <th className="px-4 py-2.5 text-right font-medium">Opened</th>
                  <th className="px-4 py-2.5 text-right font-medium">That&apos;s</th>
                </tr>
              </thead>
              <tbody className="num divide-y divide-line">
                {score.rows.map((r) => (
                  <tr key={r.from}>
                    <td className="px-4 py-2.5">
                      {pct(r.from)} to {pct(r.to)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {r.opened} of {r.calls}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold">{pct(r.opened / r.calls)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {past.length > 0 && (
              <ul className="card divide-y divide-line overflow-hidden text-sm" aria-label="Recent calls">
                {past.map((p) => (
                  <li key={`${p.name}-${p.area}-${p.date}`} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{p.area}</span>{" "}
                      <span className="text-ink-soft">
                        {p.name}, {prettyDate(p.date, { weekday: "short", month: "short", day: "numeric" })}
                      </span>
                    </span>
                    <span className="num text-ink-soft">{percent(p.chance)}</span>
                    <span className={`w-24 text-right font-medium ${p.opened ? "text-good" : "text-ink-soft"}`}>{p.opened ? "Opened" : "Stayed shut"}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
