"use client";

import { Check, Copy, LogOut, MapPin, MessageSquare, Navigation, Radio, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MountainViewer, type MountainPin } from "@/components/MountainViewer";
import { SectionTitle } from "@/components/ui";
import type { CrewSessionView } from "@/lib/radar";

const SHOUTS = ["Hold chair!", "Meet at base", "Drop in!", "Lunch break", "Pow stash here!"] as const;

const COLOR_HEX: Record<string, string> = {
  sky: "#38bdf8",
  berry: "#f472b6",
  mint: "#34d399",
  sun: "#fbbf24",
  peach: "#fb923c",
  lilac: "#a78bfa",
};

interface ActiveSummary {
  id: string;
  code: string;
  title: string;
  expiresAt: string;
  host: { username: string; displayName: string; color: string };
  memberCount: number;
}

export function RadarClient({
  slug,
  mountainName,
  signedIn,
  initialSessions,
  initialSession,
  samplePoints,
}: {
  slug: string;
  mountainName: string;
  signedIn: boolean;
  initialSessions: ActiveSummary[];
  initialSession: CrewSessionView | null;
  samplePoints: { label: string; lat: number; lon: number; speedMps: number }[];
}) {
  const [session, setSession] = useState<CrewSessionView | null>(initialSession);
  const [joinCode, setJoinCode] = useState("");
  const [title, setTitle] = useState(`${mountainName} Crew`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [simIndex, setSimIndex] = useState(0);

  const poll = useCallback(async (code: string) => {
    const res = await fetch(`/api/radar/${encodeURIComponent(code)}`);
    if (res.ok) {
      const data = (await res.json()) as { session: CrewSessionView };
      setSession(data.session);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    const id = window.setInterval(() => {
      void poll(session.code);
    }, 5000);
    return () => window.clearInterval(id);
  }, [session, poll]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/radar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mountain: slug, title }),
    });
    setBusy(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Couldn't start crew session.");
      return;
    }
    const { session: created } = (await res.json()) as { session: { code: string } };
    await poll(created.code);
  }

  async function onJoin(code: string) {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/radar/${encodeURIComponent(clean)}`);
    setBusy(false);
    if (!res.ok) {
      setError("Crew code not found or expired.");
      return;
    }
    const data = (await res.json()) as { session: CrewSessionView };
    setSession(data.session);
    setJoinCode("");
  }

  async function sendPing(payload: { lat?: number; lon?: number; speedMps?: number; shout?: string }) {
    if (!session) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/radar/${encodeURIComponent(session.code)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setBusy(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error ?? "Couldn't update location.");
      return;
    }
    const data = (await res.json()) as { session: CrewSessionView };
    setSession(data.session);
  }

  function pingLiveGps() {
    if (!navigator.geolocation) {
      setError("Geolocation unavailable in this browser.");
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void sendPing({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          speedMps: Math.max(0, pos.coords.speed ?? 0),
        });
      },
      () => {
        setBusy(false);
        setError("Location permission denied — try 'Simulate run ping' below to test semantic trail-% projection.");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  function pingSimulated() {
    const pt = samplePoints[simIndex % samplePoints.length];
    if (!pt) return;
    setSimIndex((i) => i + 1);
    void sendPing({ lat: pt.lat, lon: pt.lon, speedMps: pt.speedMps });
  }

  async function onLeave() {
    if (!session) return;
    await fetch(`/api/radar/${encodeURIComponent(session.code)}`, { method: "DELETE" });
    setSession(null);
  }

  async function copyInvite() {
    if (!session) return;
    const url = `${window.location.origin}/mountains/${slug}/radar?code=${session.code}`;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const pins: MountainPin[] = useMemo(
    () =>
      (session?.members ?? []).map((m) => ({
        id: m.user.username,
        lat: m.lat,
        lon: m.lon,
        label: m.user.displayName,
        sub: m.shout ? `"${m.shout}"` : m.trailName && m.progressPct ? `${m.progressPct}% ${m.trailName}` : m.statusText,
        color: COLOR_HEX[m.user.color] ?? "#38bdf8",
        kind: "crew",
      })),
    [session],
  );

  return (
    <div className="space-y-6">
      <MountainViewer slug={slug} pins={pins} />

      {error && <p className="rounded-xl border border-bad/30 bg-bad/10 px-4 py-2.5 text-sm text-bad">{error}</p>}

      {!session ? (
        <div className="grid gap-6 md:grid-cols-2">
          <section className="card space-y-4 p-5">
            <SectionTitle>Start a Crew Radar session</SectionTitle>
            <p className="text-sm text-ink-soft">
              Ephemeral mutual-consent location sharing that projects your crew onto named trails and lifts (<strong className="text-ink">“68% down McConkey&apos;s · ETA base 2m”</strong>). Auto-expires after 8 hours.
            </p>
            {signedIn ? (
              <form onSubmit={onCreate} className="flex flex-wrap gap-2">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={60}
                  className="min-w-0 flex-1 rounded-lg border border-line bg-raised px-3 py-2 text-sm"
                />
                <button type="submit" disabled={busy} className="btn-primary">
                  <Radio size={14} aria-hidden /> Start radar
                </button>
              </form>
            ) : (
              <p className="text-sm text-ink-soft">Sign in to start a session or ping your location.</p>
            )}
          </section>

          <section className="card space-y-4 p-5">
            <SectionTitle>Join your crew</SectionTitle>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onJoin(joinCode);
              }}
              className="flex gap-2"
            >
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="6-char crew code (e.g. K7M2P9)"
                maxLength={10}
                className="num min-w-0 flex-1 rounded-lg border border-line bg-raised px-3 py-2 text-sm uppercase"
              />
              <button type="submit" disabled={busy || !joinCode.trim()} className="btn-primary">
                Join
              </button>
            </form>
            {initialSessions.length > 0 && (
              <div className="space-y-2 border-t border-line pt-3">
                <div className="text-xs text-ink-faint">Active friend sessions here</div>
                <ul className="space-y-1.5">
                  {initialSessions.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => void onJoin(s.code)}
                        className="card-raised flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:border-line-strong"
                      >
                        <span>
                          <span className="font-medium">{s.title}</span>{" "}
                          <span className="text-xs text-ink-soft">by {s.host.displayName}</span>
                        </span>
                        <span className="num text-xs text-accent">
                          {s.code} · {s.memberCount} live
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Active session bar */}
          <section className="card flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-good" aria-hidden />
              <div>
                <div className="font-semibold">{session.title}</div>
                <div className="num text-xs text-ink-soft">
                  Crew code: <strong className="text-ink">{session.code}</strong> · {session.members.length} live · auto-expires{" "}
                  {new Date(session.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={copyInvite} className="btn-ghost text-xs">
                {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                {copied ? "Copied link" : "Share crew link"}
              </button>
              {signedIn && (
                <>
                  <button type="button" disabled={busy} onClick={pingLiveGps} className="btn-primary text-xs">
                    <Navigation size={13} aria-hidden /> Ping GPS
                  </button>
                  {samplePoints.length > 0 && (
                    <button type="button" disabled={busy} onClick={pingSimulated} className="btn-ghost text-xs">
                      <MapPin size={13} aria-hidden /> Simulate run ping
                    </button>
                  )}
                  <button type="button" onClick={onLeave} className="btn-ghost text-xs text-ink-soft hover:text-bad">
                    <LogOut size={13} aria-hidden /> Off
                  </button>
                </>
              )}
            </div>
          </section>

          {/* 1-tap glove-friendly shouts */}
          {signedIn && (
            <section className="card space-y-2.5 p-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-ink-soft">
                <MessageSquare size={12} aria-hidden /> 1-tap glove-friendly pings
              </div>
              <div className="flex flex-wrap gap-2">
                {SHOUTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={busy}
                    onClick={() => void sendPing({ shout: s })}
                    className="rounded-xl border border-line bg-raised px-3.5 py-2 text-sm font-medium transition-colors hover:border-accent/60 hover:text-accent"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Glanceable Live Activity style crew cards */}
          <section className="space-y-3">
            <SectionTitle right={`${session.members.length} active`}>
              <span className="inline-flex items-center gap-1.5">
                <Users size={13} aria-hidden /> Crew status
              </span>
            </SectionTitle>
            {session.members.length === 0 ? (
              <p className="card p-6 text-center text-sm text-ink-soft">No live pings yet — tap “Ping GPS” or “Simulate run ping” above to put yourself on the 3D radar.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {session.members.map((m) => (
                  <div key={m.user.username} className="card space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full" style={{ background: COLOR_HEX[m.user.color] ?? "#38bdf8" }} />
                        <span className="font-semibold">{m.user.displayName}</span>
                        {m.isMe && <span className="chip text-[10px]">You</span>}
                      </div>
                      <span className="num text-[11px] text-ink-faint">
                        {new Date(m.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-ink">{m.statusText}</div>
                    {m.progressPct !== null && (
                      <div className="space-y-1">
                        <div className="h-2 overflow-hidden rounded-full bg-raised">
                          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${m.progressPct}%` }} />
                        </div>
                        <div className="num flex justify-between text-[11px] text-ink-faint">
                          <span>{m.trailName}</span>
                          <span>{m.progressPct}%</span>
                        </div>
                      </div>
                    )}
                    {m.shout && (
                      <div className="rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1.5 text-xs font-medium text-accent">
                        “{m.shout}”
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
