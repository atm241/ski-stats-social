"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

/** Enter the code the watch app is showing to connect it to this account. */
export function ConnectWatch() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/watch/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setResult(res.ok ? { ok: true, text: "Connected. Your watch will show it in a few seconds." } : { ok: false, text: body.error ?? "Something went wrong. Try again." });
      if (res.ok) {
        setCode("");
        router.refresh();
      }
    } catch {
      setResult({ ok: false, text: "Couldn't reach Gapr. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card space-y-3 p-5 text-sm">
      <p className="text-ink-soft">The watch app comes with the iPhone app. Open Gapr on your watch, tap Connect account, and enter the code it shows. Days you record on the watch then upload on their own.</p>
      <div className="flex gap-2">
        <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={10} placeholder="Code from your watch" aria-label="Code from your watch" autoComplete="off" autoCapitalize="characters" spellCheck={false} className="input num uppercase placeholder:normal-case" />
        <button className="btn-primary shrink-0" disabled={busy || !code.trim()}>
          Connect watch
        </button>
      </div>
      {result && (
        <p role="status" className={result.ok ? "text-good" : "text-bad"}>
          {result.text}
        </p>
      )}
    </form>
  );
}
