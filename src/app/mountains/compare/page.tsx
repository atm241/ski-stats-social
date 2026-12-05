import { ArrowLeft, Box, Clock, Compass, Scale, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { DIFFICULTY_COLOR, DIFFICULTY_NAME, DIFFICULTY_ORDER, normDifficulty, SectionTitle } from "@/components/ui";
import { currentUser } from "@/lib/auth";
import { runCatalog } from "@/lib/completion";
import { liftWaitForecast } from "@/lib/liftWaitsServer";
import { listMountains, loadMountain } from "@/lib/mountain/registry";
import { mountainPulses } from "@/lib/pulses";

export const metadata = { title: "Compare 3D Mountains" };

const FT = 3.28084;

async function summarizeMountain(slug: string, me: Awaited<ReturnType<typeof currentUser>>) {
  const [mt, waits, pulses] = await Promise.all([loadMountain(slug), liftWaitForecast(slug), mountainPulses(slug, me)]);
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of mt.grid.heights) {
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  const catalog = runCatalog(mt);
  const diffCounts: Record<string, number> = {};
  for (const d of catalog.values()) {
    const k = normDifficulty(d);
    if (k) diffCounts[k] = (diffCounts[k] ?? 0) + 1;
  }
  const medianWaitS =
    waits.length > 0 ? Math.round(waits.reduce((s, w) => s + w.medianS, 0) / waits.length) : null;

  return {
    slug,
    name: mt.name,
    runs: catalog.size,
    lifts: mt.lifts.filter((l) => l.name).length,
    vertFt: Math.round((hi - lo) * FT),
    peakFt: Math.round(hi * FT),
    diffCounts,
    diffTotal: Object.values(diffCounts).reduce((a, b) => a + b, 0),
    medianWaitS,
    pulseCount: pulses.length,
  };
}

export default async function CompareMountainsPage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const [me, all, sp] = await Promise.all([currentUser(), listMountains(), searchParams]);
  const valid = new Set(all.map((m) => m.slug));
  const slugA = sp.a && valid.has(sp.a) ? sp.a : (all.find((m) => m.slug === "park-city")?.slug ?? all[0].slug);
  const slugB = sp.b && valid.has(sp.b) ? sp.b : (all.find((m) => m.slug === "snowbird-alta")?.slug ?? all[1]?.slug ?? all[0].slug);

  const [a, b] = await Promise.all([summarizeMountain(slugA, me), summarizeMountain(slugB, me)]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-1">
        <Link href="/mountains" className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
          <ArrowLeft size={12} aria-hidden /> All 3D mountains
        </Link>
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <Scale size={24} className="text-accent" aria-hidden /> Compare 3D Mountains
        </h1>
        <p className="text-sm text-ink-soft">Side-by-side relief, trail difficulty DNA, historical lift queues, and active 48h Snow Pulses.</p>
      </header>

      <form method="GET" className="card grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto]">
        <select name="a" defaultValue={slugA} aria-label="First mountain" className="rounded-lg border border-line bg-raised px-3 py-2 text-sm">
          {all.map((m) => (
            <option key={m.slug} value={m.slug}>
              {m.name}
            </option>
          ))}
        </select>
        <select name="b" defaultValue={slugB} aria-label="Second mountain" className="rounded-lg border border-line bg-raised px-3 py-2 text-sm">
          {all.map((m) => (
            <option key={m.slug} value={m.slug}>
              {m.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn-primary justify-center text-sm">
          Compare
        </button>
      </form>

      <div className="grid gap-6 md:grid-cols-2">
        {[a, b].map((m, idx) => {
          const other = idx === 0 ? b : a;
          return (
            <section key={`${m.slug}-${idx}`} className="card space-y-5 p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-xl font-semibold">{m.name}</h2>
                  <p className="num mt-0.5 text-xs text-ink-soft">Peak {m.peakFt.toLocaleString()} ft</p>
                </div>
                <Link href={`/mountains/${m.slug}`} className="btn-ghost px-2.5 py-1 text-xs">
                  <Box size={12} aria-hidden /> Open 3D
                </Link>
              </div>

              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div className="card-raised p-3">
                  <dt className="label">Vertical relief</dt>
                  <dd className={`num mt-1 text-xl font-semibold ${m.vertFt >= other.vertFt ? "text-vert" : ""}`}>
                    {m.vertFt.toLocaleString()} ft
                  </dd>
                </div>
                <div className="card-raised p-3">
                  <dt className="label">Named runs</dt>
                  <dd className={`num mt-1 text-xl font-semibold ${m.runs >= other.runs ? "text-accent" : ""}`}>{m.runs}</dd>
                </div>
                <div className="card-raised p-3">
                  <dt className="label">Lifts</dt>
                  <dd className="num mt-1 text-xl font-semibold">{m.lifts}</dd>
                </div>
                <div className="card-raised p-3">
                  <dt className="label flex items-center gap-1">
                    <Clock size={11} aria-hidden /> Avg lift wait
                  </dt>
                  <dd className="num mt-1 text-xl font-semibold">
                    {m.medianWaitS !== null ? `${Math.max(1, Math.round(m.medianWaitS / 60))}m` : "—"}
                  </dd>
                </div>
              </dl>

              {m.diffTotal > 0 && (
                <div className="space-y-2">
                  <SectionTitle>Terrain DNA</SectionTitle>
                  <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                    {DIFFICULTY_ORDER.filter((d) => m.diffCounts[d]).map((d) => (
                      <div key={d} style={{ flexGrow: m.diffCounts[d], background: DIFFICULTY_COLOR[d] }} title={DIFFICULTY_NAME[d]} />
                    ))}
                  </div>
                  <div className="num flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
                    {DIFFICULTY_ORDER.filter((d) => m.diffCounts[d]).map((d) => (
                      <span key={d}>
                        {DIFFICULTY_NAME[d]}: <strong className="text-ink">{Math.round((m.diffCounts[d] / m.diffTotal) * 100)}%</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-line pt-3 text-xs text-ink-soft">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck size={12} className="text-good" aria-hidden /> {m.pulseCount} active 48h pulses
                </span>
                <Link href={`/mountains/${m.slug}/planner`} className="inline-flex items-center gap-1 text-accent hover:underline">
                  <Compass size={12} aria-hidden /> Tour Planner →
                </Link>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
