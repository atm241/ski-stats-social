import { NextResponse } from "next/server";
import { listMountains } from "@/lib/mountain/registry";

/** Lists all prebuilt 3D resorts for the mobile 3D tab and clients. */
export async function GET() {
  const mountains = await listMountains();
  return NextResponse.json({ mountains });
}
