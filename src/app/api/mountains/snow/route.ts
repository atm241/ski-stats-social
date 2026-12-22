import { NextResponse } from "next/server";
import { snowReport } from "@/lib/snowReport";

export const dynamic = "force-dynamic";

/** Past and forecast snow at every built mountain; `report` is null when the weather service can't be reached. */
export async function GET() {
  return NextResponse.json({ report: await snowReport() });
}
