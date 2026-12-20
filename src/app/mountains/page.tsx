import { ArrowRight, Compass, Scale } from "lucide-react";
import Link from "next/link";
import { listMountains } from "@/lib/mountain/registry";
import { MountainsDirectory } from "./MountainsDirectory";

export const metadata = { title: "Mountains" };

export default async function MountainsPage() {
  const mountains = await listMountains();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Mountains</h1>
          <p className="mt-1 text-sm text-ink-soft">Interactive 3D terrain, avalanche bulletins, snowfall forecasts, and logged days.</p>
        </div>
        <Link href="/mountains/compare" className="btn-ghost text-sm">
          <Scale size={14} aria-hidden /> Compare two
        </Link>
      </div>

      <Link href="/explore" className="card group flex items-center gap-4 p-5 transition-colors hover:border-line-strong hover:bg-raised">
        <Compass size={22} className="shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-ink">Backcountry &amp; Global Terrain</div>
          <p className="mt-0.5 text-xs text-ink-soft">
            Load any peak or resort worldwide with slope angle, aspect, sun exposure, and GPX tour planning.
          </p>
        </div>
        <ArrowRight size={16} className="shrink-0 text-ink-soft transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
      </Link>

      <MountainsDirectory mountains={mountains.map((m) => ({ slug: m.slug, name: m.name, resorts: m.resorts }))} />
    </div>
  );
}
