import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

/** Serves a user's profile photo. Versioned URLs (?v=<ms>) are immutable; bare ones revalidate quickly. */
export async function GET(req: Request, { params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const user = await prisma.user.findUnique({
    where: { username, suspendedAt: null },
    select: { avatarImage: { select: { mimeType: true, bytes: true } } },
  });
  if (!user?.avatarImage) return new NextResponse("Not found", { status: 404 });

  const hasVersionParam = new URL(req.url).searchParams.has("v");
  return new NextResponse(Buffer.from(user.avatarImage.bytes), {
    status: 200,
    headers: {
      "Content-Type": user.avatarImage.mimeType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": hasVersionParam ? "public, max-age=31536000, immutable" : "public, max-age=300",
    },
  });
}
