"use client";

import { ChartNoAxesColumn, House, type LucideIcon, Mountain, Trophy, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; short?: string; icon: LucideIcon; also?: string[] };

/** The five places in Gapr. Everything else hangs off one of them, or the account menu. */
function places(username: string | undefined): Item[] {
  return [
    { href: "/", label: "Feed", icon: House },
    { href: "/mountains", label: "Mountains", icon: Mountain, also: ["/explore"] },
    { href: "/leaderboard", label: "Leaderboard", short: "Ranks", icon: Trophy },
    { href: "/people", label: "Crew", icon: Users, also: ["/plans", "/challenges", "/trips/plan"] },
    ...(username ? [{ href: `/u/${username}`, label: "My stats", icon: ChartNoAxesColumn }] : []),
  ];
}

const within = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
const isActive = (path: string, item: Item) => [item.href, ...(item.also ?? [])].some((h) => within(path, h));

/** Top navigation from `md` up. */
export function MainNav({ username }: { username?: string }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="ml-4 hidden h-full items-stretch gap-6 md:flex">
      {places(username).map((item) => {
        const active = isActive(path, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center border-b-2 pt-0.5 text-[15px] font-medium transition-colors ${
              active ? "border-accent text-ink" : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** The same places as a thumb-reachable bar on phones. */
export function TabBar({ username }: { username?: string }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="mx-auto flex max-w-lg">
        {places(username).map((item) => {
          const active = isActive(path, item);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex h-14 flex-col items-center justify-center gap-1 text-xs font-medium ${active ? "text-accent" : "text-ink-soft"}`}
              >
                <item.icon size={20} aria-hidden />
                {item.short ?? item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
