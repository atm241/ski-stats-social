import { ArrowLeft, Sparkles } from "lucide-react";
import Link from "next/link";
import { CharacterDesigner } from "@/components/CharacterDesigner";
import { requireUser } from "@/lib/auth";
import { parseSkierKit } from "@/lib/skierKit";

export const metadata = { title: "3D Fit Studio" };

export default async function FitStudioPage() {
  const me = await requireUser();
  const kit = parseSkierKit(me.kit);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1">
        <Link href={`/u/${me.username}`} className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
          <ArrowLeft size={12} aria-hidden /> Back to @{me.username}
        </Link>
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <Sparkles size={24} className="text-accent" aria-hidden /> 3D Character &amp; Fit Studio
        </h1>
        <p className="text-sm text-ink-soft">Dial in your exact jacket, bibs, helmet or beanie, goggles tint, and skis or snowboard with custom hex colors.</p>
      </header>

      <CharacterDesigner initialKit={kit} />
    </div>
  );
}
