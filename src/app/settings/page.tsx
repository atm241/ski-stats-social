import { Download, Mail, Upload as UploadIcon } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { CharacterDesigner } from "@/components/CharacterDesigner";
import { GetTheApp } from "@/components/GetTheApp";
import { MapModePicker } from "@/components/MapModePicker";
import { ThemePicker } from "@/components/ThemePicker";
import { SectionTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { inboundDomain } from "@/lib/inbound";
import { FEATURES } from "@/lib/features";
import { effectiveTier, entitlementsFor } from "@/lib/plans";
import { userQuiver } from "@/lib/quiver";
import { parseSkierKit } from "@/lib/skierKit";
import { listBlockedUsers } from "@/lib/safety";
import { regenerateUploadAddress, setGlobalBoard, signOut, unblockAction } from "../actions";
import { CopyButton } from "./CopyButton";
import { ProfileForm } from "./ProfileForm";
import { DeleteAccount } from "./DeleteAccount";
import { NotificationSettings } from "./NotificationSettings";
import { PrivacyForm } from "./PrivacyForm";
import { QuiverPanel } from "./QuiverPanel";
import { isVisibility } from "@/lib/visibility";
import { safeNext } from "@/lib/nextPath";
import { ConnectWatch } from "./ConnectWatch";
import { SyncTokens } from "./SyncTokens";

const STATUS: Record<string, { label: string; className: string }> = {
  imported: { label: "Imported", className: "text-good border-good/30 bg-good/10" },
  duplicate: { label: "Duplicate", className: "text-accent border-accent/30 bg-accent/10" },
  skipped: { label: "Skipped", className: "text-warn border-warn/30 bg-warn/10" },
  error: { label: "Failed", className: "text-bad border-bad/30 bg-bad/10" },
};

const SECTIONS = [
  { id: "profile", label: "Profile" },
  { id: "privacy", label: "Privacy" },
  { id: "notifications", label: "Notifications" },
  { id: "import", label: "Adding days" },
  { id: "gear", label: "Gear" },
  { id: "display", label: "Look and maps" },
  { id: "account", label: "Plan and data" },
] as const;

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ welcome?: string; next?: string; section?: string }> }) {
  const me = await requireUser();
  const { welcome, next: rawNext, section: rawSection } = await searchParams;
  const section = SECTIONS.find((s) => s.id === rawSection)?.id ?? "profile";
  const next = safeNext(rawNext);
  const [uploads, tokens, quiver, dayCount, blocked] = await Promise.all([
    prisma.upload.findMany({ where: { userId: me.id }, orderBy: { createdAt: "desc" }, take: 25 }),
    prisma.apiToken.findMany({ where: { userId: me.id }, orderBy: { createdAt: "desc" } }),
    userQuiver(me.id),
    prisma.skiDay.count({ where: { userId: me.id } }),
    listBlockedUsers(me.id),
  ]);
  const address = me.uploadToken ? `${me.uploadToken}@${inboundDomain()}` : null;
  const kit = parseSkierKit(me.kit);
  const tier = effectiveTier(me);
  const ent = entitlementsFor(tier);

  if (welcome) {
    return (
      <div className="mx-auto max-w-2xl space-y-10">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Welcome to Gapr</h1>
          <p className="mt-1 text-ink-soft">Pick a name and theme, then add your first ski day. You can change everything later in Settings.</p>
        </div>
        <section>
          <SectionTitle right={me.email ?? "demo account"}>Profile</SectionTitle>
          <ProfileForm user={me} isNew />
        </section>
        {next && (
          <Link href={next} className="btn-primary">
            {next.startsWith("/invite/") ? "Continue to your invite" : "Continue where you were"} →
          </Link>
        )}
        <GetTheApp />
        <ThemePicker />
        {!next && (
          <Link href="/upload" className="btn-primary">
            Add your first ski day →
          </Link>
        )}
        {!me.kit && (
          <section id="fit">
            <SectionTitle right="One-time setup (optional)">3D replay figure</SectionTitle>
            <p className="mb-3 text-xs text-ink-soft">
              Pick skier or snowboarder and your colors for 3D day replays. You can change it later under Settings, Gear.
            </p>
            <CharacterDesigner initialKit={kit} compact />
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
      <div className="grid gap-8 md:grid-cols-[180px_1fr]">
        <nav aria-label="Settings" className="flex flex-wrap gap-1 self-start md:flex-col">
          {SECTIONS.map((s) => (
            <Link
              key={s.id}
              href={s.id === "profile" ? "/settings" : `/settings?section=${s.id}`}
              aria-current={s.id === section ? "page" : undefined}
              className={`flex items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors pointer-coarse:min-h-11 ${s.id === section ? "bg-raised text-ink" : "text-ink-soft hover:bg-raised hover:text-ink"}`}
            >
              {s.label}
            </Link>
          ))}
        </nav>
        <div className="max-w-3xl min-w-0 space-y-10">
          {section === "profile" && (
            <>
              <section>
                <SectionTitle right={me.email ?? "demo account"}>Profile</SectionTitle>
                <ProfileForm user={me} />
              </section>

              <form action={signOut}>
                <button className="btn-ghost">Sign out</button>
              </form>
            </>
          )}
          {section === "privacy" && (
            <>
              <section id="privacy">
                <SectionTitle>Privacy</SectionTitle>
                <PrivacyForm defaultVisibility={isVisibility(me.defaultVisibility) ? me.defaultVisibility : "public"} hideTrackEnds={me.hideTrackEnds} />
              </section>

              <section id="blocked">
                <SectionTitle right={blocked.length ? <span className="num">{blocked.length}</span> : undefined}>Blocked people</SectionTitle>
                {blocked.length ? (
                  <ul className="card divide-y divide-line overflow-hidden">
                    {blocked.map((u) => (
                      <li key={u.username} className="flex items-center gap-3 px-4 py-3 text-sm">
                        <Avatar user={u} size={34} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{u.displayName}</div>
                          <div className="truncate text-xs text-ink-soft">@{u.username}</div>
                        </div>
                        <form action={unblockAction.bind(null, u.username)}>
                          <button className="btn-ghost">Unblock</button>
                        </form>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="card p-5 text-sm text-ink-soft">Nobody. You can block someone from their profile, and you won&apos;t see each other anywhere on Gapr.</p>
                )}
              </section>

              <section id="leaderboards">
                <SectionTitle>Leaderboards</SectionTitle>
                <div className="card flex flex-wrap items-center justify-between gap-4 p-5 text-sm">
                  <div className="max-w-xl">
                    <div className="font-medium">{me.globalBoard ? "You're on the public leaderboard" : "You're on friends boards only"}</div>
                    <p className="mt-1 text-ink-soft">
                      Friends (people you follow who follow you back) always see your stats. The public board ranks everyone who joins it by vertical, days, resorts, best day and uphill. Top speed is never ranked publicly.
                    </p>
                  </div>
                  <form action={setGlobalBoard.bind(null, !me.globalBoard)}>
                    <button className={me.globalBoard ? "btn-ghost" : "btn-primary"}>{me.globalBoard ? "Leave the public board" : "Join the public board"}</button>
                  </form>
                </div>
              </section>
            </>
          )}
          {section === "notifications" && (
            <section id="notifications">
              <SectionTitle>Notifications</SectionTitle>
              <NotificationSettings off={me.notifyOff} />
            </section>
          )}
          {section === "import" && (
            <>
              <section>
                <SectionTitle
                  right={
                    <Link href="/upload" className="hover:text-ink">
                      Upload a file →
                    </Link>
                  }
                >
                  Recent imports
                </SectionTitle>
                {uploads.length === 0 ? (
                  <p className="card p-6 text-center text-sm text-ink-soft">Nothing yet. Upload a file or email one in.</p>
                ) : (
                  <ul className="card divide-y divide-line overflow-hidden">
                    {uploads.map((u) => {
                      const st = STATUS[u.status] ?? STATUS.error;
                      const dayIds = JSON.parse(u.dayIds) as string[];
                      const Icon = u.source === "email" ? Mail : UploadIcon;
                      return (
                        <li key={u.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 text-sm">
                          <span className={`mt-0.5 rounded-md border px-2 py-0.5 text-xs font-medium ${st.className}`}>{st.label}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 truncate">
                              <Icon size={13} className="shrink-0 text-ink-faint" aria-hidden />
                              <span className="truncate">{u.fileName}</span>
                            </div>
                            <div className="text-ink-soft">{u.message}</div>
                            {dayIds.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-3">
                                {dayIds.map((id, i) => (
                                  <Link key={id} href={`/days/${id}`} className="text-accent hover:underline">
                                    View day {dayIds.length > 1 ? i + 1 : ""} →
                                  </Link>
                                ))}
                              </div>
                            )}
                          </div>
                          <time className="num text-xs text-ink-faint" dateTime={u.createdAt.toISOString()}>
                            {u.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                          </time>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section>
                <SectionTitle>Email in your days</SectionTitle>
                <div className="card space-y-4 p-5 text-sm">
                  <p className="text-ink-soft">Send a GPX file to your private address and it lands on your profile. You&apos;ll get a receipt by email.</p>
                  {address ? (
                    <div className="flex items-center gap-2">
                      <code className="num min-w-0 flex-1 truncate rounded-lg border border-line bg-raised px-3 py-2.5 text-[13px] select-all">{address}</code>
                      <CopyButton text={address} />
                    </div>
                  ) : (
                    <form action={regenerateUploadAddress}>
                      <button className="btn-primary">Create my upload address</button>
                    </form>
                  )}
                  <ol className="list-decimal space-y-1.5 pl-5 text-ink-soft marker:text-ink-faint">
                    <li>
                      <span className="text-ink">Slopes:</span> open a day → ••• → Export As → GPX → Mail.
                    </li>
                    <li>
                      <span className="text-ink">Garmin Connect:</span> activity → settings → Export to GPX, then email the file.
                    </li>
                    <li>Save the address as a contact so it&apos;s two taps from any share sheet.</li>
                  </ol>
                  {address && (
                    <form action={regenerateUploadAddress} className="border-t border-line pt-3">
                      <button className="text-xs text-ink-faint hover:text-bad">Get a new address (the old one stops working)</button>
                    </form>
                  )}
                </div>
              </section>

              <section id="watch">
                <SectionTitle>Apple Watch app</SectionTitle>
                <ConnectWatch />
              </section>

              <section>
                <SectionTitle>Connected devices</SectionTitle>
                <SyncTokens tokens={tokens.map((t) => ({ id: t.id, name: t.name, createdAt: t.createdAt.toISOString(), lastUsedAt: t.lastUsedAt?.toISOString() ?? null }))} />
              </section>
            </>
          )}
          {section === "gear" && (
            <>
              <section id="quiver">
                <SectionTitle right={`${quiver.filter((g) => !g.retired).length} active`}>Skis &amp; gear</SectionTitle>
                <QuiverPanel items={quiver} />
              </section>

              <section>
                <SectionTitle
                  right={
                    <Link href="/fit" className="hover:text-ink">
                      Open full screen →
                    </Link>
                  }
                >
                  3D replay figure
                </SectionTitle>
                <CharacterDesigner initialKit={kit} compact />
              </section>
            </>
          )}
          {section === "display" && (
            <>
              <ThemePicker />
              <MapModePicker />
            </>
          )}
          {section === "account" && (
            <>
              {(FEATURES.passes || tier !== "free") && <section id="membership">
                <SectionTitle right={tier === "founder" && me.founderNumber ? `Founder #${me.founderNumber}` : ent.badgeLabel}>Membership &amp; support</SectionTitle>
                <div className="card flex flex-wrap items-center justify-between gap-4 p-5 text-sm">
                  <div className="max-w-xl space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium text-ink">
                      <span>{ent.badgeLabel}{tier === "founder" && me.founderNumber ? ` #${me.founderNumber}` : ""}</span>
                      <span className="chip text-xs!">{ent.maxPhotosPerDay} photos/day</span>
                      {ent.watermarkFreeExports && <span className="chip text-xs! text-good">Watermark-free exports</span>}
                    </div>
                    <p className="text-ink-soft">
                      {tier === "free"
                        ? "Core tracking, 3D maps, avalanche forecasts, and exports are free forever with zero ads. Optional passes & keepsakes help fund Gapr."
                        : tier === "founder"
                          ? "Thank you for helping keep Gapr free and ad-free for everyone — your Founder perks never expire."
                          : `Your Winter Pass is active${me.planExpiresAt ? ` through ${me.planExpiresAt.toISOString().slice(0, 10)}` : ""} with no auto-renewal.`}
                    </p>
                  </div>
                  {FEATURES.passes && (
                    <Link href="/pricing" className="btn-ghost shrink-0">
                      {tier === "free" ? "Explore passes & keepsakes →" : "View pricing →"}
                    </Link>
                  )}
                </div>
              </section>}

              <section id="export">
                <SectionTitle right={`${dayCount} ${dayCount === 1 ? "day" : "days"}`}>Export your data</SectionTitle>
                <div className="card flex flex-wrap items-center justify-between gap-4 p-5 text-sm">
                  <div className="max-w-xl">
                    <div className="font-medium">Download everything</div>
                    <p className="mt-1 text-ink-soft">
                      One ZIP with every ski day as a GPX file, plus your trips, gear and stats in <code className="text-xs text-ink">gapr-archive.json</code>. Always free.
                    </p>
                  </div>
                  <a href="/api/me/export" download className="btn-primary shrink-0">
                    <Download size={14} aria-hidden /> Download ZIP
                  </a>
                </div>
              </section>

              <section>
                <SectionTitle>Delete account</SectionTitle>
                <DeleteAccount username={me.username} />
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
