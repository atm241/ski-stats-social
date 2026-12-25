import "server-only";
import { prisma } from "./db";
import { listMountains } from "./mountain/registry";

/** Mountains people starred. */

const MAX_SUGGESTED = 4;

/** Slugs, oldest star first. */
export async function favoriteMountains(userId: string): Promise<string[]> {
  const rows = await prisma.favoriteMountain.findMany({ where: { userId }, orderBy: [{ createdAt: "asc" }, { mountain: "asc" }], select: { mountain: true } });
  return rows.map((r) => r.mountain);
}

/** False when there's no such mountain. */
export async function setFavorite(userId: string, mountain: string, on: boolean): Promise<boolean> {
  if (!(await listMountains()).some((m) => m.slug === mountain)) return false;
  if (on) await prisma.favoriteMountain.createMany({ data: { userId, mountain }, skipDuplicates: true });
  else await prisma.favoriteMountain.deleteMany({ where: { userId, mountain } });
  return true;
}

/** Someone's favorites, and while they have none, the mountains they've skied most. */
export async function favoritesFor(userId: string): Promise<{ favorites: string[]; suggested: string[] }> {
  const favorites = await favoriteMountains(userId);
  if (favorites.length) return { favorites, suggested: [] };
  const [skied, mountains] = await Promise.all([
    prisma.skiDay.groupBy({ by: ["resortName"], where: { userId, resortName: { not: null } }, _count: true, orderBy: { _count: { resortName: "desc" } } }),
    listMountains(),
  ]);
  const slugs = skied.flatMap((d) => mountains.find((m) => m.resorts.includes(d.resortName!))?.slug ?? []);
  return { favorites, suggested: [...new Set(slugs)].slice(0, MAX_SUGGESTED) };
}
