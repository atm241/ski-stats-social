import { NextResponse } from "next/server";
import { deleteUserAccount } from "@/lib/account";
import { userFromRequest } from "@/lib/auth";
import { saveNames } from "@/lib/profile";

/** Who a token belongs to: the phone app checks its sign-in with this. */
export async function GET(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  return NextResponse.json({ username: user.username, displayName: user.displayName });
}

/** Change your name from the phone app. Body: { displayName, username }. */
export async function PATCH(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { displayName?: unknown; username?: unknown };
  const r = await saveNames(user.id, { displayName: body.displayName, username: body.username });
  return r.ok ? NextResponse.json({ username: r.username, displayName: r.displayName }) : NextResponse.json({ error: r.error }, { status: 400 });
}

/** Delete your account from the phone app. Body: { "confirm": "<your username>" }. */
export async function DELETE(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const { confirm } = (await req.json().catch(() => ({}))) as { confirm?: string };
  if (String(confirm ?? "").trim().toLowerCase() !== user.username) return NextResponse.json({ error: `Type ${user.username} to confirm.` }, { status: 400 });
  await deleteUserAccount(user);
  return NextResponse.json({ deleted: true });
}
