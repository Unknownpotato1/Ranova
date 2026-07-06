import { NextRequest, NextResponse } from "next/server";
import { getDataLayer } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/territories?north=&south=&east=&west= */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const north = parseFloat(sp.get("north") ?? "");
    const south = parseFloat(sp.get("south") ?? "");
    const east = parseFloat(sp.get("east") ?? "");
    const west = parseFloat(sp.get("west") ?? "");
    if ([north, south, east, west].some((n) => Number.isNaN(n))) {
      return NextResponse.json({ ok: false, error: "Invalid bbox" }, { status: 400 });
    }
    const db = getDataLayer();
    const territories = await db.getTerritoriesInBbox({ north, south, east, west });
    return NextResponse.json({ ok: true, territories });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
