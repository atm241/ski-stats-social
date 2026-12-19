import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { createGearItem, userQuiver } from "@/lib/quiver";

export async function GET(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json({ items: await userQuiver(me.id) });
}

export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createGearItem(me.id, {
    name: body.name,
    kind: body.kind,
    brand: body.brand,
    lengthCm: body.lengthCm,
    waistMm: body.waistMm,
    din: body.din,
    bslMm: body.bslMm,
    isDefault: body.isDefault,
    productUrl: body.productUrl,
  });
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ item: res.item }, { status: 201 });
}
