"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

type Item = { href: string; label: string; mobileOnly?: boolean };

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
}

/**
 * Secondary destinations behind a "More" dropdown. On phones it also carries Feed and Stats, which
 * the top bar hides below `sm` to stay on one line at 375px.
 */
export function MoreMenu({ signedIn, username }: { signedIn: boolean; username?: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const items: Item[] = [
    ...(signedIn ? [{ href: "/", label: "Feed", mobileOnly: true }] : []),
    ...(signedIn && username ? [{ href: `/u/${username}`, label: "Stats", mobileOnly: true }] : []),
    { href: "/explore", label: "Atlas" },
    { href: "/trips/plan", label: "Trip Planner" },
    { href: "/challenges", label: "Challenges" },
    { href: "/pricing", label: "Pricing" },
    ...(signedIn ? [{ href: "/people", label: "People" }, { href: "/fit", label: "3D Fit Studio" }] : []),
  ];
  const active = items.some((i) => !i.mobileOnly && isActive(path, i.href));

  // close on navigation
  const [lastPath, setLastPath] = useState(path);
  if (lastPath !== path) {
    setLastPath(path);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:px-3 ${
          active || open ? "border-line-strong bg-raised text-accent" : "border-transparent text-ink-soft hover:bg-raised hover:text-ink"
        }`}
      >
        More
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <ul id={menuId} role="menu" className="card absolute right-0 z-40 mt-2 w-48 overflow-hidden p-1 shadow-lg">
          {items.map((i) => {
            const on = isActive(path, i.href);
            return (
              <li key={i.href} role="none" className={i.mobileOnly ? "sm:hidden" : undefined}>
                <Link
                  role="menuitem"
                  href={i.href}
                  aria-current={on ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={`block rounded-md px-3 py-2 text-sm transition-colors ${on ? "bg-raised font-medium text-accent" : "text-ink-soft hover:bg-raised hover:text-ink"}`}
                >
                  {i.label}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
