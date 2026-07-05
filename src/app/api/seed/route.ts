import { NextRequest, NextResponse } from "next/server";
import { getDataLayer } from "@/lib/db";
import { polygonAreaKm2, polygonCenter } from "@/lib/geo/geometry";
import { geohashForPolygon } from "@/lib/geo/geohash";
import type { User, Territory, GeoJSONPolygon } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/seed?lat=<lat>&lng=<lng>
 *
 * Creates demo AI players with territories near the given lat/lng so the
 * leaderboard and map aren't empty on first load. Idempotent — if demo
 * players already exist, just refresh their territories around the new
 * center.
 */

const DEMO_NAMES = ["Trailblazer", "MapMarathoner", "LoopLord", "StriderX", "PacePirate"];

function makeSquarePolygon(lat: number, lng: number, sizeDeg: number): GeoJSONPolygon {
  const half = sizeDeg / 2;
  return {
    type: "Polygon",
    coordinates: [[
      [lng - half, lat - half],
      [lng + half, lat - half],
      [lng + half, lat + half],
      [lng - half, lat + half],
      [lng - half, lat - half],
    ]],
  };
}

function makeIrregularPolygon(lat: number, lng: number, sizeDeg: number, seed: number): GeoJSONPolygon {
  // 8-point star-ish blob using deterministic offsets
  const points: [number, number][] = [];
  const n = 8 + (seed % 4);
  for (let i = 0; i < n; i++) {
    const angle = (i / n) * Math.PI * 2;
    const r = sizeDeg * (0.6 + 0.4 * Math.sin(seed + i * 1.7));
    points.push([
      lng + Math.cos(angle) * r,
      lat + Math.sin(angle) * r,
    ]);
  }
  points.push(points[0]); // close ring
  return { type: "Polygon", coordinates: [points] };
}

export async function POST(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const lat = parseFloat(sp.get("lat") ?? "37.7749");
    const lng = parseFloat(sp.get("lng") ?? "-122.4194");
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      return NextResponse.json({ ok: false, error: "Invalid lat/lng" }, { status: 400 });
    }
    const db = getDataLayer();
    const now = Date.now();

    // Check if demo users already exist
    const allUsers = await db.listUsers(10000);
    const existingDemo = allUsers.filter((u) => u.id.startsWith("demo_"));
    if (existingDemo.length === 0) {
      // Create demo users
      for (let i = 0; i < DEMO_NAMES.length; i++) {
        const name = DEMO_NAMES[i];
        const u: User = {
          id: `demo_${i}_${name.toLowerCase()}`,
          displayName: name,
          email: `${name.toLowerCase()}@ranova.demo`,
          photoURL: null,
          totalAreaKm2: 0,
          currentStreak: Math.floor(Math.random() * 14) + 1,
          longestStreak: Math.floor(Math.random() * 30) + 7,
          lastRunDate: null,
          createdAt: now - Math.floor(Math.random() * 30) * 86400000,
        };
        await db.upsertUser(u);
      }
    }

    // Place 5 demo territories in a 1.5km ring around the user's location
    const demoUsers = (await db.listUsers(10000)).filter((u) => u.id.startsWith("demo_"));
    // Clean up previous demo territories
    for (const u of demoUsers) {
      const ts = await db.getTerritoriesByOwner(u.id);
      for (const t of ts) {
        await db.deleteTerritory(t.id);
      }
    }
    for (let i = 0; i < demoUsers.length; i++) {
      const u = demoUsers[i];
      const angle = (i / demoUsers.length) * Math.PI * 2;
      const distDeg = 0.012 + (i % 3) * 0.003; // ~1.3-1.7km from center
      const tLat = lat + Math.sin(angle) * distDeg;
      const tLng = lng + Math.cos(angle) * distDeg / Math.cos(lat * Math.PI / 180);
      const sizeDeg = 0.004 + (i % 3) * 0.0015; // ~400-550m squares
      const poly = i % 2 === 0
        ? makeSquarePolygon(tLat, tLng, sizeDeg)
        : makeIrregularPolygon(tLat, tLng, sizeDeg, i + 1);
      const area = polygonAreaKm2(poly);
      const center = polygonCenter(poly);
      const t: Territory = {
        id: `demo_t_${i}_${u.id}`,
        ownerId: u.id,
        ownerName: u.displayName,
        polygon: poly,
        areaKm2: area,
        capturedAt: now - Math.floor(Math.random() * 7) * 86400000,
        lastDefendedAt: now - Math.floor(Math.random() * 3) * 86400000,
        geohash: geohashForPolygon(poly),
        center,
      };
      await db.upsertTerritory(t);
      // Update user's totalAreaKm2
      await db.updateUserStats(u.id, { totalAreaKm2: area, lastRunDate: new Date(t.capturedAt).toISOString().slice(0, 10) });
    }

    return NextResponse.json({
      ok: true,
      seeded: demoUsers.length,
      center: { lat, lng },
    });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
