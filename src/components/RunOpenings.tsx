import type { RopeReportView } from "@/lib/ropeReports";
import type { RunOpeningsData } from "@/lib/runOpenings";
import Link from "next/link";
import { snowInches } from "@/lib/snowReportShared";
import { RopeReports } from "./RopeReports";
import { Difficulty, SectionTitle } from "./ui";

const MAX_NAMES = 8;

/**
 * On a mountain's page: runs that opened lately. `data` comes from the resort's own report, with the snow that
 * fell while they were closed, and is null where there's none. `reports` are from people there. `runs` are the
 * ones you can report, null when signed out.
 */
export function RunOpenings({ slug, data, reports, runs }: { slug: string; data: RunOpeningsData | null; reports: RopeReportView[]; runs: { name: string; difficulty: string | null }[] | null }) {
  return (
    <section id="openings" className="scroll-mt-20">
      <SectionTitle
        right={
          data && (
            <span className="num">
              {data.open} of {data.total} runs open{data.only && ` at ${data.only}`}
            </span>
          )
        }
      >
        Recently opened
      </SectionTitle>
      <RopeReports
        slug={slug}
        initial={reports}
        runs={runs}
        empty={data ? (data.groups.length ? null : `No ${data.only ? `${data.only} ` : ""}runs have opened with new snow in the past week.`) : "Nobody has reported a rope drop here in the past two days."}
      >
        {data?.groups.map((g) => (
          <div key={`${g.area}-${g.when}`} className="flex items-start gap-4 px-4 py-3.5">
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-[15px]">
                <span className="font-semibold">{g.area}</span> <span className="num text-sm whitespace-nowrap text-ink-soft">{g.when}</span>
              </p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft">
                {g.runs.slice(0, MAX_NAMES).map((r) => (
                  <li key={r.name} className="flex items-center gap-1.5">
                    <Difficulty level={r.difficulty} size={10} />
                    {r.name}
                  </li>
                ))}
                {g.runs.length > MAX_NAMES && <li>and {g.runs.length - MAX_NAMES} more</li>}
              </ul>
            </div>
            {g.snowIn != null && (
              <p className="shrink-0 text-right">
                <span className="num block text-lg font-semibold text-vert">
                  {snowInches(g.snowIn)}″{g.atLeast && "+"}
                </span>
                <span className="block text-xs text-ink-soft">while closed</span>
              </p>
            )}
          </div>
        ))}
      </RopeReports>
      {data && (
        <p className="mt-3 text-sm">
          <Link href="/mountains/rope-drops" className="tap font-medium text-accent hover:underline">
            What may open next
          </Link>
        </p>
      )}
      {data && (
        <p className="mt-2 text-xs text-ink-faint">
          Run status from{" "}
          <a href={data.page} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">
            {data.source}
          </a>
          , checked {data.checked.replace(/^Today/, "today")}. Snow is a summit estimate for up to a week before opening.
        </p>
      )}
    </section>
  );
}
