import { Globe2 } from "lucide-react";
import { currentUser } from "@/lib/auth";
import { GlobalExplorerClient } from "./GlobalExplorerClient";

export const metadata = { title: "Global 3D Atlas & Backcountry Explorer" };

export default async function GlobalExplorePage() {
  const me = await currentUser();
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2.5 text-3xl font-semibold tracking-tight">
          <Globe2 size={26} className="text-accent" aria-hidden /> Global 3D Atlas &amp; Backcountry Studio
        </h1>
        <p className="text-sm text-ink-soft">
          Build live on-demand 3D terrain for any of ~4,900 ski resorts worldwide or any backcountry peak on Earth — complete with X-Ray Slope shading, Winter Sun scrubbing, click-to-draw Tour Planning, and GPX export.
        </p>
      </header>

      <GlobalExplorerClient signedIn={!!me} />
    </div>
  );
}
