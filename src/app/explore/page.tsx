import { currentUser } from "@/lib/auth";
import { GlobalExplorerClient } from "./GlobalExplorerClient";

export const metadata = { title: "Backcountry & Global Terrain" };

export default async function GlobalExplorePage() {
  const me = await currentUser();
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Backcountry &amp; Global Terrain</h1>
        <p className="text-sm text-ink-soft">
          Load 3D terrain for any ski resort or backcountry peak with slope angle, aspect, winter sun exposure, tour planning, and GPX export.
        </p>
      </header>

      <GlobalExplorerClient signedIn={!!me} />
    </div>
  );
}
