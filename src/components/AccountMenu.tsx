"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { signOut } from "@/app/actions";
import { FEATURES } from "@/lib/features";

const ITEM = "block w-full rounded px-3 py-2 text-left text-sm text-ink hover:bg-raised focus-visible:bg-raised focus-visible:outline-none";

/** Your avatar: account pages that aren't part of day-to-day use. `reports`: how many are open, for moderators only. */
export function AccountMenu({ name, username, reports, children }: { name: string; username: string; reports: number | null; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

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
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <div ref={root} className="relative flex">
      <button
        ref={button}
        type="button"
        aria-label={`Your account, ${name}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="tap rounded-full focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        {children}
      </button>
      {open && (
        <div id={id} className="absolute top-full right-0 z-50 mt-2 w-56 rounded-lg border border-line-strong bg-surface p-1 shadow-lg">
          <Link href={`/u/${username}`} onClick={close} className={`${ITEM} mb-1`}>
            <span className="block font-semibold">{name}</span>
            <span className="block text-ink-soft">@{username}</span>
          </Link>
          <div className="border-t border-line pt-1">
            <Link href="/settings" onClick={close} className={ITEM}>
              Settings
            </Link>
            <Link href="/settings?section=gear" onClick={close} className={ITEM}>
              Skis &amp; gear
            </Link>
            <Link href="/fit" onClick={close} className={ITEM}>
              3D replay figure
            </Link>
            {FEATURES.passes && (
              <Link href="/pricing" onClick={close} className={ITEM}>
                Pricing
              </Link>
            )}
            {reports !== null && (
              <Link href="/moderation" onClick={close} className={ITEM}>
                Reports{reports > 0 && <span className="num ml-2 text-accent">{reports}</span>}
              </Link>
            )}
          </div>
          <form action={signOut} className="mt-1 border-t border-line pt-1">
            <button className={ITEM}>Sign out</button>
          </form>
        </div>
      )}
    </div>
  );
}
