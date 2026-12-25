"use client";

import { Star } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

/** Saves a star. Throws if the server didn't take it. */
async function saveFavorite(mountain: string, favorite: boolean) {
  const res = await fetch("/api/mountains/favorites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mountain, favorite }) });
  if (!res.ok) throw new Error(String(res.status));
}

/** Favorites that change as soon as a star is tapped, and change back if it couldn't be saved. */
export function useFavorites(initial: string[]) {
  const [favorites, setFavorites] = useState(initial);
  const turns = useRef(new Map<string, number>());
  const set = (slug: string, on: boolean) => setFavorites((list) => (on ? [...list.filter((s) => s !== slug), slug] : list.filter((s) => s !== slug)));
  const toggle = async (slug: string) => {
    const on = !favorites.includes(slug);
    const turn = (turns.current.get(slug) ?? 0) + 1;
    turns.current.set(slug, turn);
    set(slug, on);
    try {
      await saveFavorite(slug, on);
    } catch {
      if (turns.current.get(slug) === turn) set(slug, !on);
    }
  };
  return { favorites, toggle };
}

/** The star beside a mountain. Signed out, it leads to signing in and back. */
export function StarButton({ name, on, onToggle, signInFrom, size = 18 }: { name: string; on: boolean; onToggle: () => void; signInFrom?: string; size?: number }) {
  const look = `inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-raised ${on ? "text-accent" : "text-ink-faint hover:text-ink"}`;
  if (signInFrom)
    return (
      <Link href={`/login?next=${encodeURIComponent(signInFrom)}`} aria-label={`Sign in to add ${name} to favorites`} className={look}>
        <Star size={size} aria-hidden />
      </Link>
    );
  return (
    <button type="button" onClick={onToggle} aria-pressed={on} aria-label={`Favorite ${name}`} className={look}>
      <Star size={size} fill={on ? "currentColor" : "none"} aria-hidden />
    </button>
  );
}

/** The star on a mountain's own page. */
export function FavoriteButton({ slug, name, initial, signedIn }: { slug: string; name: string; initial: boolean; signedIn: boolean }) {
  const { favorites, toggle } = useFavorites(initial ? [slug] : []);
  return <StarButton name={name} on={favorites.includes(slug)} onToggle={() => void toggle(slug)} signInFrom={signedIn ? undefined : `/mountains/${slug}`} size={22} />;
}
