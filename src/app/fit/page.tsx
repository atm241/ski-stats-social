import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { CharacterDesigner } from "@/components/CharacterDesigner";
import { requireUser } from "@/lib/auth";
import { parseSkierKit } from "@/lib/skierKit";

export const metadata = { title: "3D replay figure" };

export default async function FitStudioPage() {
  const me = await requireUser();
  const kit = parseSkierKit(me.kit);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1">
        <Link href="/settings?section=gear" className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink">
          <ArrowLeft size={12} aria-hidden /> Back to settings
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">3D replay figure</h1>
        <p className="text-sm text-ink-soft">Set your skier or snowboarder style and colors for 3D day replays.</p>
      </header>

      <CharacterDesigner initialKit={kit} />
    </div>
  );
}
