import { NextResponse } from "next/server";
import { apiPhoto, caller, notFound } from "@/lib/api";
import { prisma } from "@/lib/db";
import { FEATURES } from "@/lib/features";
import { cleanPhoto } from "@/lib/photoClean";
import { effectiveTier, entitlementsFor } from "@/lib/plans";
import { clientIp, rateLimit } from "@/lib/rateLimit";

const MAX_PHOTO_BYTES = 2_500_000;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`photo:${me.id}:${clientIp(req.headers)}`, 30, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many photo uploads." }, { status: 429 });
  }

  const day = await prisma.skiDay.findUnique({ where: { id }, select: { id: true, userId: true } });
  if (!day || day.userId !== me.id) return notFound();

  const tier = effectiveTier(me);
  const { maxPhotosPerDay } = entitlementsFor(tier);
  const existingCount = await prisma.dayPhoto.count({ where: { dayId: day.id } });
  if (existingCount >= maxPhotosPerDay) {
    const msg =
      tier === "free" && FEATURES.passes
        ? `Free accounts include up to ${maxPhotosPerDay} photos per ski day. Upgrade on /pricing for up to 12 photos per day.`
        : `You can add up to ${maxPhotosPerDay} photos to a ski day.`;
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Missing image file." }, { status: 400 });
  if (!ALLOWED_MIME.has(file.type)) return NextResponse.json({ error: "Only JPEG, PNG, or WebP images are supported." }, { status: 400 });
  if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
    return NextResponse.json({ error: "Image must be under 2.5 MB." }, { status: 413 });
  }

  const clean = await cleanPhoto(new Uint8Array(await file.arrayBuffer()));
  if (!clean) return NextResponse.json({ error: "That file isn't a valid JPEG, PNG, or WebP image." }, { status: 400 });

  const photo = await prisma.dayPhoto.create({
    data: { dayId: day.id, userId: me.id, ...clean },
    select: { id: true, width: true, height: true },
  });

  return NextResponse.json(apiPhoto(photo));
}
