import { Box, Check, HeartHandshake, Printer, ShieldCheck, Sparkles, Zap } from "lucide-react";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  effectiveTier,
  FOUNDER_CAP,
  FOUNDER_PRICE_USD,
  FREE_PLEDGE,
  PASS_FEATURES,
  WINTER_PRICE_USD,
} from "@/lib/plans";
import { stripeConfigured } from "@/lib/stripe";
import { PassButton } from "./PricingActions";

export const metadata = {
  title: "Pricing — Free & Ad-Free Forever",
  description: "No ads, no surprise subscriptions, no safety paywalls. See how Gapr funds a permanent free tier through optional passes and physical keepsakes.",
};

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ checkout?: string; kind?: string }> }) {
  const sp = await searchParams;
  const [me, founderClaimed] = await Promise.all([
    currentUser(),
    prisma.user.count({ where: { planTier: "founder" } }),
  ]);
  const stripeLive = stripeConfigured();
  const tier = effectiveTier(me);
  const founderRemaining = Math.max(0, FOUNDER_CAP - founderClaimed);
  const founderPct = Math.min(100, Math.round((founderClaimed / FOUNDER_CAP) * 100));

  return (
    <div className="mx-auto max-w-5xl space-y-12 pb-8">
      <header className="mx-auto max-w-2xl space-y-3 text-center">
        <span className="chip text-xs font-medium text-accent">
          <HeartHandshake size={12} aria-hidden /> Zero ads · Zero auto-renewals
        </span>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-5xl">Free forever. Zero ads. Built for skiers.</h1>
        <p className="text-base text-ink-soft sm:text-lg">
          Core GPS tracking, 54 3D mountains, avalanche danger roses, and social replays stay free for every skier. Optional seasonal passes and physical keepsakes keep the lights on.
        </p>
      </header>

      {sp.checkout === "success" && (
        <div className="rounded-xl border border-good/40 bg-good/10 px-4 py-3 text-center text-sm text-good">
          Payment received! Your {sp.kind === "founder" ? "Founder Pass" : "Winter Pass"} activates within a few seconds via webhook — thank you for keeping Gapr ad-free.
        </div>
      )}
      {sp.checkout === "cancelled" && (
        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-center text-sm text-ink-soft">
          Checkout cancelled — nothing was charged.
        </div>
      )}

      {/* Three-tier grid */}
      <section className="grid gap-5 lg:grid-cols-3">
        {/* Free Forever */}
        <article className="card flex flex-col gap-5 p-6">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-ink">Gapr Free</h2>
              <span className="chip text-[10px]! uppercase">Forever</span>
            </div>
            <div className="num flex items-baseline gap-1.5">
              <span className="text-4xl font-extrabold tracking-tight text-ink">$0</span>
              <span className="text-sm text-ink-soft">no ads, ever</span>
            </div>
            <p className="text-xs text-ink-soft">Everything you need to track, explore in 3D, and share every ski day.</p>
          </div>

          <ul className="flex-1 space-y-2.5 text-sm text-ink-soft">
            {PASS_FEATURES.free.map((f) => (
              <li key={f} className="flex items-start gap-2">
                <Check size={15} className="mt-0.5 shrink-0 text-good" aria-hidden />
                <span>{f}</span>
              </li>
            ))}
          </ul>

          <Link href={me ? "/upload" : "/login"} className="btn-ghost w-full justify-center">
            {me ? "Upload a ski day" : "Start free"}
          </Link>
        </article>

        {/* Winter Pass */}
        <article className="card flex flex-col gap-5 p-6">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-ink">Winter Pass</h2>
              <span className="chip text-[10px]! text-accent uppercase">No auto-renew</span>
            </div>
            <div className="num flex items-baseline gap-1.5">
              <span className="text-4xl font-extrabold tracking-tight text-ink">${WINTER_PRICE_USD}</span>
              <span className="text-sm text-ink-soft">/ season (through Sept 1)</span>
            </div>
            <p className="text-xs text-ink-soft">Roughly a quarter of Slopes Explore — one manual payment only when you want extras.</p>
          </div>

          <ul className="flex-1 space-y-2.5 text-sm text-ink-soft">
            {PASS_FEATURES.winter.map((f) => (
              <li key={f} className="flex items-start gap-2">
                <Check size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                <span>{f}</span>
              </li>
            ))}
          </ul>

          <PassButton
            kind="winter"
            label={`Get Winter Pass · $${WINTER_PRICE_USD}`}
            stripeLive={stripeLive}
            signedIn={!!me}
            userEmail={me?.email}
            isCurrent={tier === "winter" || tier === "founder"}
          />
        </article>

        {/* Founder Pass */}
        <article className="card flex flex-col gap-5 border-accent/60 p-6 ring-1 ring-accent/25">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-lg font-semibold text-ink">
                <Sparkles size={16} className="text-accent" aria-hidden /> Founder Pass
              </h2>
              <span className="rounded-md border border-accent/40 bg-accent/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-accent uppercase">
                Capped {FOUNDER_CAP}
              </span>
            </div>
            <div className="num flex items-baseline gap-1.5">
              <span className="text-4xl font-extrabold tracking-tight text-ink">${FOUNDER_PRICE_USD}</span>
              <span className="text-sm text-ink-soft">one-time · lifetime</span>
            </div>
            <p className="text-xs text-ink-soft">Early-supporter ownership pass that locks in every Winter Pass perk forever.</p>
          </div>

          <div className="space-y-1.5 rounded-xl border border-line bg-raised p-3">
            <div className="num flex items-center justify-between text-xs">
              <span className="font-medium text-ink">{founderRemaining} of {FOUNDER_CAP} remaining</span>
              <span className="text-ink-faint">{founderClaimed} claimed</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-hover">
              <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.max(2, founderPct)}%` }} />
            </div>
          </div>

          <ul className="flex-1 space-y-2.5 text-sm text-ink-soft">
            {PASS_FEATURES.founder.map((f) => (
              <li key={f} className="flex items-start gap-2">
                <Check size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                <span>{f}</span>
              </li>
            ))}
          </ul>

          <PassButton
            kind="founder"
            label={`Claim Founder Pass · $${FOUNDER_PRICE_USD}`}
            primary
            stripeLive={stripeLive}
            signedIn={!!me}
            userEmail={me?.email}
            soldOut={founderRemaining === 0 && tier !== "founder"}
            isCurrent={tier === "founder"}
          />
        </article>
      </section>

      {/* Pledge */}
      <section className="card space-y-4 p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} className="text-good" aria-hidden />
          <h2 className="text-lg font-semibold text-ink">What we will never paywall</h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {FREE_PLEDGE.map((item) => (
            <div key={item.title} className="rounded-xl border border-line bg-raised p-4">
              <h3 className="text-sm font-semibold text-ink">{item.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-soft">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Keepsakes */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-ink">Physical keepsakes — open any ski day to preview</h2>
            <p className="mt-0.5 text-sm text-ink-soft">
              Vector posters and watertight 3D `.STL` files are free to download. Ordered prints &amp; plaques fund Gapr directly with 0% app-store tax.
            </p>
          </div>
          {me ? (
            <Link href={`/u/${me.username}`} className="text-sm font-medium text-accent hover:underline">
              Open your ski days →
            </Link>
          ) : (
            <Link href="/mountains" className="text-sm font-medium text-accent hover:underline">
              Browse 3D mountains →
            </Link>
          )}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card flex items-start gap-4 p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
              <Printer size={20} aria-hidden />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="font-semibold text-ink">Swiss Topo Paper Posters</h3>
                <span className="num text-xs font-medium text-accent">$39–$49 framed</span>
              </div>
              <p className="text-xs leading-relaxed text-ink-soft">
                Archival 18×24&quot; prints in Swiss Paper, Blueprint Glacier, or Obsidian Foil featuring your exact ski tracks, contours, and telemetry. Free SVG &amp; PNG download on every day page.
              </p>
            </div>
          </div>
          <div className="card flex items-start gap-4 p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
              <Box size={20} aria-hidden />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="font-semibold text-ink">3D-Printed Mountain Plaques</h3>
                <span className="num text-xs font-medium text-accent">$49–$189</span>
              </div>
              <p className="text-xs leading-relaxed text-ink-soft">
                Tactile resort relief plaques with your skied runs raised right out of the terrain. Export the watertight `.STL` free for Bambu/Prusa printers, or reserve a finished multi-color print.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Transparency */}
      <section className="card-raised space-y-2 p-5 text-xs leading-relaxed text-ink-soft">
        <div className="flex items-center gap-2 font-semibold text-ink">
          <Zap size={14} className="text-accent" aria-hidden /> How we stay free without ads
        </div>
        <p>
          All 54 resort 3D maps total just 13.6 MB gzipped and serve off zero-egress edge storage, while 3D rendering, replays, share cards, and poster/STL exports all run directly on your device. That keeps running costs under a penny per skier per month — so optional passes, physical keepsakes, and clearly labeled Digital Quiver gear links easily cover the servers without ever showing you an ad or selling your data.
        </p>
      </section>
    </div>
  );
}
