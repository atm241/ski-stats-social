import { SectionTabs } from "@/components/SectionTabs";
import { smallMapUrl } from "@/lib/mountain/maps";
import { listMountains } from "@/lib/mountain/registry";
import { MountainsDirectory } from "./MountainsDirectory";

export const metadata = { title: "Mountains" };

export default async function MountainsPage() {
  const mountains = await listMountains();
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">Mountains</h1>
      <SectionTabs section="mountains" current="/mountains" />
      <MountainsDirectory mountains={mountains.map((m) => ({ slug: m.slug, name: m.name, resorts: m.resorts, map: smallMapUrl(m.slug) }))} />
    </div>
  );
}
