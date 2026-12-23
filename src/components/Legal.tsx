import Link from "next/link";
import { isDraft, LEGAL } from "@/lib/legal";

const PAGES = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/guidelines", label: "Community rules" },
  { href: "/support", label: "Support" },
];

/** Links to the legal and help pages, for the site footer. */
export function LegalLinks() {
  return PAGES.map((p) => (
    <Link key={p.href} href={p.href} className="text-ink-soft underline hover:text-accent">
      {p.label}
    </Link>
  ));
}

/** Shared frame for the privacy policy, terms, community rules and support pages. */
export function LegalPage({ title, intro, dated = true, children }: { title: string; intro: string; dated?: boolean; children: React.ReactNode }) {
  return (
    <article className="max-w-2xl space-y-8 text-[15px] leading-relaxed text-ink-soft">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight text-ink">{title}</h1>
        {dated && LEGAL.effectiveDate && <p className="text-sm">In effect since {LEGAL.effectiveDate}</p>}
        <p>{intro}</p>
      </header>
      {isDraft && (
        <p className="rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-ink">
          <strong className="font-semibold">Draft.</strong> This page isn&apos;t final. Highlighted parts still need to be filled in.
        </p>
      )}
      {children}
    </article>
  );
}

export function Part({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="space-y-3 [&_a]:text-accent [&_a]:underline [&_strong]:font-medium [&_strong]:text-ink [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

const GAP = { operator: "legal name", contactEmail: "contact email", jurisdiction: "state and country", refunds: "refund policy", effectiveDate: "date" } as const;

/** A fact from src/lib/legal.ts, or a highlighted gap while it's missing. */
export function Fact({ name }: { name: keyof typeof LEGAL }) {
  const value = LEGAL[name];
  if (!value) return <mark className="rounded bg-warn/20 px-1 text-ink">[{GAP[name]}]</mark>;
  return name === "contactEmail" ? <a href={`mailto:${value}`}>{value}</a> : value;
}
