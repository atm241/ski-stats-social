import Link from "next/link";

const SECTIONS = {
  mountains: [
    { href: "/mountains", label: "Our mountains" },
    { href: "/explore", label: "Anywhere else" },
    { href: "/mountains/compare", label: "Compare" },
  ],
  crew: [
    { href: "/people", label: "Friends" },
    { href: "/challenges", label: "Challenges" },
    { href: "/trips/plan", label: "Plan a trip" },
  ],
} as const;

/** The pages inside one of the main places, so each is one tap from the others. */
export function SectionTabs({ section, current }: { section: keyof typeof SECTIONS; current: string }) {
  return (
    <nav aria-label={section === "crew" ? "Crew" : "Mountains"} className="flex gap-6 border-b border-line">
      {SECTIONS[section].map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === current ? "page" : undefined}
          className={`-mb-px flex items-end border-b-2 pb-2.5 text-[15px] pointer-coarse:min-h-11 font-medium transition-colors ${
            t.href === current ? "border-accent text-ink" : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
