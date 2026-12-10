import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { avatarUrlFor } from "@/lib/avatarUrl";
import { prisma } from "@/lib/db";
import { sniffImageMime } from "@/lib/imageMagic";
import { clientIp, rateLimit } from "@/lib/rateLimit";

const MAX_AVATAR_BYTES = 512 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Sets the caller's profile photo (client pre-crops to a 256×256 JPEG). */
export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`avatar:${me.id}:${clientIp(req.headers)}`, 20, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many uploads. Try again in a few minutes." }, { status: 429 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Missing image file." }, { status: 400 });
  if (!ALLOWED_MIME.has(file.type)) return NextResponse.json({ error: "Only JPEG, PNG, or WebP images are supported." }, { status: 400 });
  if (file.size === 0 || file.size > MAX_AVATAR_BYTES) return NextResponse.json({ error: "Image must be under 512 KB." }, { status: 413 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffImageMime(bytes);
  if (!sniffed || sniffed !== file.type) return NextResponse.json({ error: "That file isn't a valid JPEG, PNG, or WebP image." }, { status: 400 });

  const now = new Date();
  await prisma.$transaction([
    prisma.userAvatar.upsert({
      where: { userId: me.id },
      create: { userId: me.id, mimeType: sniffed, bytes, updatedAt: now },
      update: { mimeType: sniffed, bytes, updatedAt: now },
    }),
    prisma.user.update({ where: { id: me.id }, data: { avatarUpdatedAt: now } }),
  ]);

  return NextResponse.json({ avatarUrl: avatarUrlFor({ username: me.username, avatarUpdatedAt: now }) });
}

/** Removes the caller's profile photo; avatars fall back to the monogram. */
export async function DELETE(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  await prisma.$transaction([
    prisma.userAvatar.deleteMany({ where: { userId: me.id } }),
    prisma.user.update({ where: { id: me.id }, data: { avatarUpdatedAt: null } }),
  ]);
  return NextResponse.json({ ok: true });
}
