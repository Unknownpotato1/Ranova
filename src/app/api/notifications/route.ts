import { NextRequest, NextResponse } from "next/server";
import { getDataLayer } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/notifications?userId=<id> — list notifications. */
export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get("userId");
    if (!userId) {
      return NextResponse.json({ ok: false, error: "userId required" }, { status: 400 });
    }
    const db = getDataLayer();
    const notifications = await db.getNotifications(userId);
    return NextResponse.json({ ok: true, notifications });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}

/**
 * POST /api/notifications
 * Body: { action: "markRead", id: string } | { action: "markAllRead", userId: string }
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { action: string; id?: string; userId?: string };
    const db = getDataLayer();
    if (body.action === "markRead" && body.id) {
      await db.markNotificationRead(body.id);
    } else if (body.action === "markAllRead" && body.userId) {
      await db.markAllNotificationsRead(body.userId);
    } else {
      return NextResponse.json({ ok: false, error: "Invalid action" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
