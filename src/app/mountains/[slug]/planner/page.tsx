import { ArrowLeft, Compass } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TourPlanner3D } from "@/components/TourPlanner3D";
import { currentUser } from "@/lib/auth";
import { fetchAvalancheBulletin } from "@/lib/avalanche";
import { listMountains, loadMountain } from "@/lib/mountain/registry";
import { mountainTours } from "@/lib/tours";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const m = (await listMountains()).find((x) => x.slug === slug);
  return { title: m ? `${m.name} · 3D Tour Planner` : "Not found" };
}

export default async function MountainPlannerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]+$/.test(slug) || !(await listMountains()).some((m) => m.slug === slug)) notFound();

  const [me, mt] = await Promise.all([currentUser(), loadMountain(slug)]);
  const [west, south, east, north] = mt.bbox;
  const [tours, avalanche] = await Promise.all([
    mountainTours(slug, me),
    fetchAvalancheBulletin((south + north) / 2, (west + east) / 2),
  ]);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <Link href={`/mountains/${slug}`} className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
          <ArrowLeft size={12} aria-hidden /> Back to {mt.name}
        </Link>
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <Compass size={24} className="text-accent" aria-hidden /> {mt.name} · 3D Tour Planner
        </h1>
        <p className="text-sm text-ink-soft">
          Click directly on the 3D terrain to draw skin tracks and descent lines with live LiDAR slope shading, the official regional avalanche rating, winter sun scrubbing, GPX export, and offline caching.
        </p>
      </header>

      <TourPlanner3D mountainKey={slug} signedIn={!!me} savedTours={tours} avalanche={avalanche} />
    </div>
  );
}
