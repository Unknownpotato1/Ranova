import { NextRequest, NextResponse } from "next/server";
import { getDataLayer } from "@/lib/db";
import type { User } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/login
 * Body: { email: string, displayName?: string }
 *
 * Simple email-based auth for the sandbox. In production, replace with
 * Firebase Auth (email/password + Google sign-in) — the rest of the app is
 * already shaped around the `User` document, so swapping the auth provider
 * is the only change needed here.
 *
 * If a user with this email exists, returns it. Otherwise creates a new one.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { email?: string; displayName?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json({ ok: false, error: "Valid email required" }, { status: 400 });
    }
    const db = getDataLayer();
    const all = await db.listUsers(10000);
    const existing = all.find((u) => (u.email ?? "").toLowerCase() === email);
    if (existing) {
      return NextResponse.json({ ok: true, user: existing });
    }
    const id = `u_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const displayName = body.displayName?.trim() || email.split("@")[0];
    const user: User = {
      id,
      displayName,
      email,
      photoURL: null,
      totalAreaKm2: 0,
      currentStreak: 0,
      longestStreak: 0,
      lastRunDate: null,
      createdAt: Date.now(),
    };
    await db.upsertUser(user);
    return NextResponse.json({ ok: true, user });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
