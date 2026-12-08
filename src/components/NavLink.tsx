"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-lg border px-2.5 py-1.5 font-medium transition-colors sm:px-3 ${
        active
          ? "border-line-strong bg-raised text-accent"
          : "border-transparent text-ink-soft hover:bg-raised hover:text-ink"
      }`}
    >
      {children}
    </Link>
  );
}
