"use client";

import { useOptimistic, useTransition } from "react";
import { ACTIVITY_HINT, ACTIVITY_KINDS, ACTIVITY_LABEL } from "@/lib/activityShared";
import { setNotifyAction } from "../actions";

/** One switch per kind of activity. Off means off everywhere: the Activity page and the iPhone. */
export function NotificationSettings({ off }: { off: string[] }) {
  const [current, change] = useOptimistic(off, (list, { kind, on }: { kind: string; on: boolean }) => (on ? list.filter((k) => k !== kind) : [...list, kind]));
  const [, start] = useTransition();
  return (
    <>
      <ul className="card divide-y divide-line overflow-hidden">
        {ACTIVITY_KINDS.map((kind) => (
          <li key={kind}>
            <label className="flex cursor-pointer items-center justify-between gap-4 px-5 py-4 text-sm">
              <span>
                <span className="block font-medium">{ACTIVITY_LABEL[kind]}</span>
                <span className="block text-ink-soft">{ACTIVITY_HINT[kind]}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={!current.includes(kind)}
                onChange={(e) => {
                  const on = e.target.checked;
                  start(async () => {
                    change({ kind, on });
                    await setNotifyAction(kind, on);
                  });
                }}
                className="peer sr-only"
              />
              <span
                aria-hidden
                className="relative h-6 w-10 shrink-0 rounded-full bg-line-strong transition-colors peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-surface after:transition-transform peer-checked:after:translate-x-4"
              />
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-ink-soft">These apply to your Activity page and to the iPhone app, if you&apos;ve turned notifications on there.</p>
    </>
  );
}
