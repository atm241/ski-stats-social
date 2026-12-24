"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_REPORT_DETAILS, REPORT_REASON_LABEL, REPORT_REASONS, REPORT_TARGET_LABEL, type ReportTargetType } from "@/lib/safetyShared";

const LINK = "tap text-xs text-ink-faint hover:text-ink";

/** Opens as soon as it's rendered; Escape and closing both go through onClose. */
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onClose={onClose}
      aria-label={title}
      className="card m-auto w-[min(26rem,calc(100vw-2rem))] space-y-4 p-5 text-left text-sm text-ink backdrop:bg-black/50"
    >
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}

async function send(path: string, body: unknown): Promise<string | null> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (res?.ok) return null;
  return ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't go through. Try again.";
}

/** "Report" for anything someone else posted, and with `block`, "Block @them" next to it. */
export function SafetyActions({ username, targetType, targetId, block = false }: { username: string; targetType: ReportTargetType; targetId: string; block?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<"report" | "block" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  /** Their page is gone once they're blocked; anywhere else, just drop what they posted. */
  const afterBlocking = () => {
    if (block) router.push("/");
    router.refresh();
  };

  async function onReport(form: FormData) {
    setBusy(true);
    setError(null);
    const alsoBlock = form.get("block") === "on";
    const problem =
      (await send("/api/safety/report", { targetType, targetId, reason: form.get("reason"), details: form.get("details") })) ??
      (alsoBlock ? await send("/api/safety/block", { username }) : null);
    setBusy(false);
    if (problem) return setError(problem);
    setSent(true);
    if (!alsoBlock) return;
    setOpen(null);
    afterBlocking();
  }

  async function onBlock() {
    setBusy(true);
    setError(null);
    const problem = await send("/api/safety/block", { username });
    setBusy(false);
    if (problem) return setError(problem);
    setOpen(null);
    afterBlocking();
  }

  const show = (which: "report" | "block") => {
    setError(null);
    setOpen(which);
  };
  const close = () => setOpen(null);

  return (
    <span className="inline-flex items-baseline gap-4">
      <button type="button" onClick={() => show("report")} className={LINK} disabled={sent}>
        {sent ? "Reported" : "Report"}
      </button>
      {block && (
        <button type="button" onClick={() => show("block")} className={LINK}>
          Block @{username}
        </button>
      )}

      {open === "report" &&
        (sent ? (
          <Dialog title="Thanks for telling us" onClose={close}>
            <p className="text-ink-soft">We&apos;ll review it. @{username} isn&apos;t told who reported them.</p>
            <button type="button" onClick={close} className="btn-primary w-full">
              Done
            </button>
          </Dialog>
        ) : (
          <Dialog title={`Report this ${REPORT_TARGET_LABEL[targetType]}`} onClose={close}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onReport(new FormData(e.currentTarget));
              }}
              className="space-y-4"
            >
              <fieldset className="space-y-2.5">
                <legend className="sr-only">What&apos;s wrong with it?</legend>
                {REPORT_REASONS.map((r) => (
                  <label key={r} className="flex cursor-pointer items-center gap-2.5">
                    <input type="radio" name="reason" value={r} required className="accent-[var(--color-accent)]" />
                    {REPORT_REASON_LABEL[r]}
                  </label>
                ))}
              </fieldset>
              <label className="block">
                <span className="label mb-1.5 block">Anything we should know? (optional)</span>
                <textarea name="details" rows={2} maxLength={MAX_REPORT_DETAILS} className="input resize-y" />
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 border-t border-line pt-4">
                <input type="checkbox" name="block" className="accent-[var(--color-accent)]" />
                Also block @{username}
              </label>
              {error && <p className="text-bad">{error}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="btn-ghost">
                  Cancel
                </button>
                <button disabled={busy} className="btn-primary">
                  {busy ? "Sending…" : "Send report"}
                </button>
              </div>
            </form>
          </Dialog>
        ))}

      {open === "block" && (
        <Dialog title={`Block @${username}?`} onClose={close}>
          <p className="text-ink-soft">
            You won&apos;t see each other&apos;s profile, days, comments or location, and you&apos;ll stop following each other. They aren&apos;t told. You can undo it in Settings, under Privacy.
          </p>
          {error && <p className="text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="btn-ghost">
              Cancel
            </button>
            <button type="button" onClick={onBlock} disabled={busy} className="btn-primary">
              {busy ? "Blocking…" : "Block"}
            </button>
          </div>
        </Dialog>
      )}
    </span>
  );
}
