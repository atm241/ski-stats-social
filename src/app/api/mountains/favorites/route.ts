import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import type { ApiFavorites } from "@/lib/apiTypes";
import { favoritesFor, setFavorite } from "@/lib/favorites";

const signedOut = () => NextResponse.json({ error: "Sign in first." }, { status: 401 });

export async function GET(req: Request) {
  const me = await caller(req);
  if (!me) return signedOut();
  return NextResponse.json((await favoritesFor(me.id)) satisfies ApiFavorites);
}

/** Star or unstar a mountain. Body: { "mountain": "park-city", "favorite": true | false } */
export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return signedOut();
  const { mountain, favorite } = (await req.json().catch(() => ({}))) as { mountain?: unknown; favorite?: unknown };
  if (typeof favorite !== "boolean") return NextResponse.json({ error: "Say whether it's a favorite." }, { status: 400 });
  if (!(await setFavorite(me.id, String(mountain ?? ""), favorite))) return NextResponse.json({ error: "No such mountain." }, { status: 404 });
  return NextResponse.json({ favorite });
}
