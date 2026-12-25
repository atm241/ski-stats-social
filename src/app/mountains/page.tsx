import { connection } from "next/server";
import { SectionTabs } from "@/components/SectionTabs";
import { currentUser } from "@/lib/auth";
import { favoritesFor } from "@/lib/favorites";
import { smallMapUrl } from "@/lib/mountain/maps";
import { regionOf } from "@/lib/mountain/regions";
import { listMountains } from "@/lib/mountain/registry";
import { snowReport } from "@/lib/snowReport";
import { MountainsDirectory } from "./MountainsDirectory";

export const metadata = { title: "Mountains" };

/** Usually the report is already in memory. If not, don't hold the page up: the browser asks for it. */
const SNOW_WAIT_MS = 1000;

export default async function MountainsPage() {
  await connection(); // snow changes through the day, so never prerender
  const me = await currentUser();
  const [mountains, snow, mine] = await Promise.all([listMountains(), snowReport(SNOW_WAIT_MS), me ? favoritesFor(me.id) : null]);
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Mountains</h1>
      <SectionTabs section="mountains" current="/mountains" />
      <MountainsDirectory mountains={mountains.map((m) => ({ slug: m.slug, name: m.name, resorts: m.resorts, region: regionOf(m.slug), map: smallMapUrl(m.slug) }))} snow={snow} mine={mine} />
    </div>
  );
}
