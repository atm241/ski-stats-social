import "server-only";
import type { User } from "@/generated/prisma/client";
import { prisma } from "./db";
import { listMountains } from "./mountain/registry";
import { friendIds } from "./social";
import { STORY_PIN_META, type StoryPinCategory } from "./storyPinsShared";

const VISIBILITIES = new Set(["public", "friends", "private"]);

export interface StoryPinView {
  id: string;
  mountain: string;
  title: string;
  body: string | null;
  category: StoryPinCategory;
  lat: number;
  lon: number;
  eleM: number | null;
  visibility: "public" | "friends" | "private";
  createdAt: string;
  author: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null };
  isMine: boolean;
}

export async function mountainStoryPins(slug: string, me: User | null): Promise<StoryPinView[]> {
  const friends = me ? await friendIds(me.id) : [];
  const rows = await prisma.mountainStoryPin.findMany({
    where: {
      mountain: slug,
      OR: [
        { visibility: "public" },
        ...(me ? [{ userId: me.id }] : []),
        ...(friends.length ? [{ visibility: "friends", userId: { in: friends } }] : []),
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 40,
    include: { user: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });

  return rows.map((r) => ({
    id: r.id,
    mountain: r.mountain,
    title: r.title,
    body: r.body,
    category: (r.category in STORY_PIN_META ? r.category : "viewpoint") as StoryPinCategory,
    lat: r.lat,
    lon: r.lon,
    eleM: r.eleM,
    visibility: (VISIBILITIES.has(r.visibility) ? r.visibility : "public") as "public" | "friends" | "private",
    createdAt: r.createdAt.toISOString(),
    author: r.user,
    isMine: me?.id === r.userId,
  }));
}

export async function createStoryPin(
  userId: string,
  slug: string,
  input: {
    title: unknown;
    body?: unknown;
    category?: unknown;
    lat: unknown;
    lon: unknown;
    eleM?: unknown;
    visibility?: unknown;
  },
) {
  if (!(await listMountains()).some((m) => m.slug === slug)) {
    return { error: "Unknown 3D mountain." as const };
  }
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 70) : "";
  if (!title) return { error: "Pin title is required." as const };

  const lat = Number(input.lat);
  const lon = Number(input.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return { error: "Valid coordinates are required." as const };
  }

  const category = typeof input.category === "string" && input.category in STORY_PIN_META ? (input.category as StoryPinCategory) : "viewpoint";
  const visibility = typeof input.visibility === "string" && VISIBILITIES.has(input.visibility) ? input.visibility : "public";
  const body = typeof input.body === "string" && input.body.trim() ? input.body.trim().slice(0, 260) : null;
  const rawEle = input.eleM !== undefined && input.eleM !== null ? Number(input.eleM) : NaN;
  const eleM = Number.isFinite(rawEle) ? Math.round(rawEle) : null;

  const pin = await prisma.mountainStoryPin.create({
    data: { userId, mountain: slug, title, body, category, lat, lon, eleM, visibility },
    include: { user: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });

  return {
    pin: {
      id: pin.id,
      mountain: pin.mountain,
      title: pin.title,
      body: pin.body,
      category,
      lat: pin.lat,
      lon: pin.lon,
      eleM: pin.eleM,
      visibility: visibility as "public" | "friends" | "private",
      createdAt: pin.createdAt.toISOString(),
      author: pin.user,
      isMine: true,
    } satisfies StoryPinView,
  };
}

export async function deleteStoryPin(userId: string, id: string) {
  const { count } = await prisma.mountainStoryPin.deleteMany({ where: { id, userId } });
  return count > 0;
}
