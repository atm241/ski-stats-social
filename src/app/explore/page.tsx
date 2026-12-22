import { currentUser } from "@/lib/auth";
import { SectionTabs } from "@/components/SectionTabs";
import { GlobalExplorerClient } from "./GlobalExplorerClient";

export const metadata = { title: "Any mountain" };

export default async function GlobalExplorePage() {
  const me = await currentUser();
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">Mountains</h1>
      <SectionTabs section="mountains" current="/explore" />
      <p className="max-w-2xl text-sm text-ink-soft">
        Look up any ski resort or backcountry peak in 3D, check slope angle, aspect and sun, then draw a tour and export it as GPX.
      </p>

      <GlobalExplorerClient signedIn={!!me} />
    </div>
  );
}
