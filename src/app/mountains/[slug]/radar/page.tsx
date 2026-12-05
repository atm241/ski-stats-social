import { ArrowLeft, Radio } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { listMountains, loadMountain } from "@/lib/mountain/registry";
import { activeMountainSessions, getCrewSession } from "@/lib/radar";
import { RadarClient } from "./RadarClient";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const m = (await listMountains()).find((x) => x.slug === slug);
  return { title: m ? `${m.name} · Crew Radar` : "Not found" };
}

export default async function MountainRadarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ code?: string }>;
}) {
  const { slug } = await params;
  const { code } = await searchParams;
  if (!/^[a-z0-9-]+$/.test(slug) || !(await listMountains()).some((m) => m.slug === slug)) notFound();

  const [me, mt] = await Promise.all([currentUser(), loadMountain(slug)]);
  const [sessions, initialSession] = await Promise.all([
    activeMountainSessions(slug, me),
    code ? getCrewSession(code, me) : Promise.resolve(null),
  ]);

  // Extract a few real named run & lift midpoints so users can simulate live semantic pings from anywhere
  const samplePoints: { label: string; lat: number; lon: number; speedMps: number }[] = [];
  for (const r of mt.runs) {
    if (!r.name || r.coords.length < 2) continue;
    const mid = r.coords[Math.floor(r.coords.length * 0.6)];
    samplePoints.push({ label: r.name, lat: mid[1], lon: mid[0], speedMps: 11.5 });
    if (samplePoints.length >= 6) break;
  }
  for (const l of mt.lifts) {
    if (!l.name || l.coords.length < 2) continue;
    const mid = l.coords[Math.floor(l.coords.length * 0.45)];
    samplePoints.push({ label: l.name, lat: mid[1], lon: mid[0], speedMps: 4.0 });
    if (samplePoints.length >= 8) break;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <Link href={`/mountains/${slug}`} className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
          <ArrowLeft size={12} aria-hidden /> Back to {mt.name}
        </Link>
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <Radio size={22} className="text-good" aria-hidden /> {mt.name} Crew Radar
        </h1>
        <p className="text-sm text-ink-soft">Glanceable trail-% progress, lift ETAs, and 1-tap shouts on the 3D mountain.</p>
      </header>

      <RadarClient
        slug={slug}
        mountainName={mt.name}
        signedIn={!!me}
        initialSessions={sessions}
        initialSession={initialSession}
        samplePoints={samplePoints}
      />
    </div>
  );
}
