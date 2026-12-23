import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { prisma } from "@/lib/db";
import { isModerator, isReportedDay } from "@/lib/moderation";
import { canSeeDay } from "@/lib/privacy";

/** Serves a stored ski-day photo after checking day visibility (or a valid share code). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const photo = await prisma.dayPhoto.findUnique({
    where: { id },
    select: {
      id: true,
      mimeType: true,
      bytes: true,
      dayId: true,
      day: { select: { userId: true, visibility: true } },
    },
  });
  if (!photo) return new NextResponse("Not found", { status: 404 });

  const shareCode = new URL(req.url).searchParams.get("share");
  let allowed = false;
  if (shareCode) {
    const link = await prisma.shareLink.findUnique({
      where: { code: shareCode },
      select: { dayId: true, revokedAt: true, owner: { select: { suspendedAt: true } } },
    });
    if (link && !link.revokedAt && !link.owner.suspendedAt && link.dayId === photo.dayId) allowed = true;
  }
  if (!allowed) {
    const me = await caller(req);
    allowed = (await canSeeDay(photo.day, me)) || (isModerator(me) && (await isReportedDay(photo.dayId)));
  }
  if (!allowed) return new NextResponse("Not found", { status: 404 });

  const cache = photo.day.visibility === "public" ? "public, max-age=31536000, immutable" : "private, max-age=3600";
  return new NextResponse(Buffer.from(photo.bytes), {
    status: 200,
    headers: {
      "Content-Type": photo.mimeType,
      "Cache-Control": cache,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
