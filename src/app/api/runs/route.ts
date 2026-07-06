import { NextRequest, NextResponse } from "next/server";
import { getDataLayer } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/runs?userId=<id> — recent runs for a user. */
export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get("userId");
    if (!userId) {
      return NextResponse.json({ ok: false, error: "userId required" }, { status: 400 });
    }
    const db = getDataLayer();
    const runs = await db.getRunsByUser(userId, 100);
    return NextResponse.json({ ok: true, runs });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
