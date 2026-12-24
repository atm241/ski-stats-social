"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { badgeText } from "@/lib/activityShared";

/** Opens what your friends did, with how much of it is new. */
export function ActivityBell({ unread }: { unread: number }) {
  const path = usePathname();
  const here = path === "/activity";
  // This header stays put between pages, so remember that these were seen until the server sends a new count.
  const [count, setCount] = useState({ sent: unread, left: unread });
  if (count.sent !== unread) setCount({ sent: unread, left: unread });
  else if (here && count.left) setCount({ sent: unread, left: 0 });
  const shown = here ? 0 : count.left;
  return (
    <Link
      href="/activity"
      aria-label={shown ? `Activity, ${shown} new` : "Activity"}
      aria-current={here ? "page" : undefined}
      className={`relative flex h-9 w-9 items-center pointer-coarse:h-11 pointer-coarse:w-11 justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${here ? "text-accent" : "text-ink-soft hover:text-ink"}`}
    >
      <Bell size={20} aria-hidden />
      {shown > 0 && <span className="num absolute top-0 right-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-xs font-semibold text-bg">{badgeText(shown)}</span>}
    </Link>
  );
}
