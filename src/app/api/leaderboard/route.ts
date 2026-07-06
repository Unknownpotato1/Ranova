import { NextRequest, NextResponse } from "next/server";
import { getDataLayer } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/leaderboard — global leaderboard ranked by total area owned. */
export async function GET() {
  try {
    const db = getDataLayer();
    const users = await db.listUsers(1000);
    const ranked = users
      .sort((a, b) => b.totalAreaKm2 - a.totalAreaKm2)
      .map((u, i) => ({ ...u, rank: i + 1 }));
    return NextResponse.json({ ok: true, leaderboard: ranked });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
