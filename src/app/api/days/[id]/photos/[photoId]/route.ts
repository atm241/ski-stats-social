import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { prisma } from "@/lib/db";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const { id, photoId } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { count } = await prisma.dayPhoto.deleteMany({
    where: { id: photoId, dayId: id, userId: me.id },
  });
  if (count === 0) return notFound();
  return NextResponse.json({ deleted: true });
}
