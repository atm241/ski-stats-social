import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { prisma } from "@/lib/db";
import { FEATURES } from "@/lib/features";
import { isInterestKind } from "@/lib/plans";
import { clientIp, rateLimit } from "@/lib/rateLimit";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  if (!FEATURES.passes && !FEATURES.keepsakes) return notFound();
  const ip = clientIp(req.headers);
  const me = await caller(req);
  if (!(await rateLimit(`interest:${me?.id ?? ip}`, 10, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    kind?: unknown;
    email?: unknown;
    dayId?: unknown;
    notes?: unknown;
  };
  if (!isInterestKind(body.kind)) {
    return NextResponse.json({ error: "Invalid interest type." }, { status: 400 });
  }

  const rawEmail = typeof body.email === "string" ? body.email : me?.email ?? "";
  const email = rawEmail.trim().toLowerCase();
  if (!email || email.length > 200 || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const dayId = typeof body.dayId === "string" && body.dayId.trim() ? body.dayId.trim().slice(0, 64) : null;
  const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 240) : null;

  const row = await prisma.passInterest.create({
    data: {
      userId: me?.id ?? null,
      email,
      kind: body.kind,
      dayId,
      notes,
    },
    select: { id: true },
  });

  return NextResponse.json({ ok: true, id: row.id }, { status: 201 });
}
