import { connection } from "next/server";
import { SectionTabs } from "@/components/SectionTabs";
import { smallMapUrl } from "@/lib/mountain/maps";
import { listMountains } from "@/lib/mountain/registry";
import { snowReport } from "@/lib/snowReport";
import { MountainsDirectory } from "./MountainsDirectory";

export const metadata = { title: "Mountains" };

/** Usually the report is already in memory. If not, don't hold the page up: the browser asks for it. */
const SNOW_WAIT_MS = 1000;

export default async function MountainsPage() {
  await connection(); // snow changes through the day, so never prerender
  const [mountains, snow] = await Promise.all([listMountains(), snowReport(SNOW_WAIT_MS)]);
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">Mountains</h1>
      <SectionTabs section="mountains" current="/mountains" />
      <MountainsDirectory mountains={mountains.map((m) => ({ slug: m.slug, name: m.name, resorts: m.resorts, map: smallMapUrl(m.slug) }))} snow={snow} />
    </div>
  );
}
