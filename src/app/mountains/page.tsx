import { ArrowRight, Globe2, Scale } from "lucide-react";
import Link from "next/link";
import { listMountains } from "@/lib/mountain/registry";
import { MountainsDirectory } from "./MountainsDirectory";

export const metadata = { title: "3D mountains" };

export default async function MountainsPage() {
  const mountains = await listMountains();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">3D mountains</h1>
          <p className="mt-1 text-sm text-ink-soft">Low-poly Living Niehues models built from elevation data, OpenStreetMap trails, satellite forest maps and lidar cliffs. Days skied here get a 3D replay.</p>
        </div>
        <Link href="/mountains/compare" className="btn-ghost text-sm">
          <Scale size={14} className="text-accent" aria-hidden /> Compare 2 mountains
        </Link>
      </div>

      <Link href="/explore" className="card group flex items-center gap-4 border-accent/40 bg-accent/5 p-5 transition-colors hover:border-accent">
        <Globe2 size={24} className="shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-ink">Global 3D Atlas &amp; Backcountry Explorer</div>
          <p className="mt-0.5 text-xs text-ink-soft">
            Generate on-demand 3D terrain for all 4,900+ global resorts (Alps, Japan, BC, Andes) or any custom backcountry peak with X-Ray Slope shading &amp; 3D Tour Planning.
          </p>
        </div>
        <ArrowRight size={16} className="shrink-0 text-accent transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>

      <MountainsDirectory mountains={mountains.map((m) => ({ slug: m.slug, name: m.name, resorts: m.resorts }))} />
    </div>
  );
}
