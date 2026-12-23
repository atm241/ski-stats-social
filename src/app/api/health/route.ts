import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { pushConfigured } from "@/lib/push";

const STARTED_AT = Date.now();

/** Lightweight readiness/liveness endpoint for Docker, Fly.io, Railway, Proxmox, and Node-RED monitors. */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      {
        ok: true,
        db: "up",
        uptimeS: Math.floor((Date.now() - STARTED_AT) / 1000),
        emailConfigured: Boolean(process.env.RESEND_API_KEY || (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)),
        pushConfigured: pushConfigured(),
        timestamp: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ ok: false, db: "down" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
