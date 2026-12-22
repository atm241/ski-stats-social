import { NextResponse } from "next/server";
import { bearerToken } from "@/lib/appSession";
import { prisma } from "@/lib/db";
import { hashToken } from "@/lib/tokens";

/** The phone app signing out: revokes the API token it was using, so it drops off Settings too. */
export async function POST(req: Request) {
  const token = bearerToken(req.headers.get("authorization"));
  if (token) await prisma.apiToken.deleteMany({ where: { tokenHash: hashToken(token) } });
  return NextResponse.json({ signedOut: true });
}
