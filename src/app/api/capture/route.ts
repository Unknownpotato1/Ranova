import { NextRequest, NextResponse } from "next/server";
import { processCapture, updateStreak, todayISO } from "@/lib/geo/capture";
import { buildPolygon, simplifyPath, polygonAreaKm2, polygonCenter, geometryAreaKm2 } from "@/lib/geo/geometry";
import { geohashForPolygon } from "@/lib/geo/geohash";
import { getDataLayer } from "@/lib/db";
import { DEFAULT_CAPTURE_CONFIG } from "@/lib/types";
import type { GpsPoint, Territory, Run, GeoJSONPolygon, GeoJSONMultiPolygon } from "@/lib/types";
import { polygonBoundingBox } from "@/lib/geo/geometry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CaptureRequestBody {
  userId: string;
  path: GpsPoint[];
}

/**
 * POST /api/capture
 *
 * Server-side run processing & territory capture. This is the Cloud Function
 * equivalent — it MUST run server-side so the client cannot lie about the
 * path. Anti-cheat validation runs before any write.
 *
 * The data layer in this sandbox is local (server-side localStorage shim —
 * still "trusted" relative to the client). In production, swap
 * `getDataLayer()` for `FirestoreDataLayer` and this route becomes the
 * Cloud Function body unchanged.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as CaptureRequestBody;
    if (!body?.userId || !Array.isArray(body?.path) || body.path.length < 4) {
      return NextResponse.json(
        { ok: false, error: "Invalid request: userId and path[>=4] required" },
        { status: 400 },
      );
    }

    const db = getDataLayer();
    const attacker = await db.getUser(body.userId);
    if (!attacker) {
      return NextResponse.json({ ok: false, error: "User not found" }, { status: 404 });
    }

    // Determine capture cooldown based on attacker's last territory's capturedAt
    const attackerTerritories = await db.getTerritoriesByOwner(attacker.id);
    const lastCaptureAt = attackerTerritories.length > 0
      ? Math.max(...attackerTerritories.map((t) => t.capturedAt))
      : null;

    // Pull potentially conflicting territories — load everything within a
    // generous bounding box around the run path. (Real Firestore: use
    // geohashQueryBounds + bbox query.)
    const bbox = pathBoundingBox(body.path, 0.005); // ~500m padding in degrees
    const candidates = await db.getTerritoriesInBbox(bbox);

    const { result, persist } = processCapture(body.path, {
      attacker,
      existingTerritories: candidates,
      lastCaptureAt,
      config: DEFAULT_CAPTURE_CONFIG,
    });

    if (!result.ok || !persist) {
      // Save the run as a flagged/failed attempt if applicable
      const run: Run = {
        id: `r_${Date.now()}_${attacker.id}_${Math.random().toString(36).slice(2, 8)}`,
        userId: attacker.id,
        startedAt: body.path[0].timestamp,
        endedAt: body.path[body.path.length - 1].timestamp,
        path: body.path,
        distanceKm: 0,
        durationSec: (body.path[body.path.length - 1].timestamp - body.path[0].timestamp) / 1000,
        avgSpeedKmh: 0,
        closedLoop: false,
        resultingTerritoryId: null,
        flaggedSuspicious: !!result.flagged,
        flaggedReason: result.flaggedReason ?? result.reason,
      };
      await db.saveRun(run);

      return NextResponse.json({
        ok: false,
        flagged: result.flagged,
        reason: result.flaggedReason ?? result.reason,
        runId: run.id,
      }, { status: result.flagged ? 422 : 400 });
    }

    // ----- Persist -----
    // 1. Shrink / delete losing territories
    for (const shrink of persist.shrunkTerritories) {
      await db.updateTerritoryPolygon(shrink.territoryId, shrink.newPolygon, shrink.newAreaKm2);
    }
    for (const tid of persist.deletedTerritoryIds) {
      await db.deleteTerritory(tid);
    }

    // 2. Update or create attacker territory
    let attackerTerritoryId: string;
    let attackerAreaKm2: number;
    let attackerPolygon: GeoJSONPolygon | GeoJSONMultiPolygon;
    if (persist.newTerritory) {
      // Brand-new territory
      const t: Territory = {
        ...persist.newTerritory,
        geohash: geohashForPolygon(persist.newTerritory.polygon),
      };
      await db.upsertTerritory(t);
      attackerTerritoryId = t.id;
      attackerAreaKm2 = t.areaKm2;
      attackerPolygon = t.polygon;
    } else if (persist.updatedAttackerTerritoryId && persist.updatedAttackerPolygon) {
      attackerTerritoryId = persist.updatedAttackerTerritoryId;
      attackerAreaKm2 = persist.updatedAttackerAreaKm2;
      attackerPolygon = persist.updatedAttackerPolygon;
      await db.updateTerritoryPolygon(attackerTerritoryId, attackerPolygon, attackerAreaKm2);
      // Refresh capturedAt timestamp on existing attacker territory
      const existing = await db.getTerritory(attackerTerritoryId);
      if (existing) {
        await db.upsertTerritory({
          ...existing,
          polygon: attackerPolygon as GeoJSONPolygon,
          areaKm2: attackerAreaKm2,
          lastDefendedAt: Date.now(),
        });
      }
    } else {
      return NextResponse.json({ ok: false, error: "Capture produced no territory change" }, { status: 500 });
    }

    // 3. Save the run record
    const distanceM = body.path.reduce((acc, _, i) => {
      if (i === 0) return 0;
      const a = body.path[i - 1];
      const b = body.path[i];
      const dx = (b.lng - a.lng) * 111000 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
      const dy = (b.lat - a.lat) * 111000;
      return acc + Math.sqrt(dx * dx + dy * dy);
    }, 0);
    const durationSec = (body.path[body.path.length - 1].timestamp - body.path[0].timestamp) / 1000;
    const run: Run = {
      id: `r_${Date.now()}_${attacker.id}_${Math.random().toString(36).slice(2, 8)}`,
      userId: attacker.id,
      startedAt: body.path[0].timestamp,
      endedAt: body.path[body.path.length - 1].timestamp,
      path: body.path,
      distanceKm: distanceM / 1000,
      durationSec,
      avgSpeedKmh: durationSec > 0 ? (distanceM / 1000) / (durationSec / 3600) : 0,
      closedLoop: true,
      resultingTerritoryId: attackerTerritoryId,
      flaggedSuspicious: false,
    };
    await db.saveRun(run);

    // 4. Save notifications to losers
    for (const n of persist.notifications) {
      await db.saveNotification(n);
    }

    // 5. Update attacker's stats (total area + streak)
    const allAttackerTerritories = await db.getTerritoriesByOwner(attacker.id);
    const totalArea = allAttackerTerritories.reduce((s, t) => s + t.areaKm2, 0);
    const { streak, longest } = updateStreak(attacker.currentStreak, attacker.lastRunDate);
    await db.updateUserStats(attacker.id, {
      totalAreaKm2: totalArea,
      currentStreak: streak,
      longestStreak: longest,
      lastRunDate: todayISO(),
    });

    return NextResponse.json({
      ok: true,
      runId: run.id,
      territoryId: attackerTerritoryId,
      attackerGainKm2: persist.attackerGainKm2,
      capturedFromOthers: persist.capturedFromOthers,
      totalAreaKm2: totalArea,
      streak,
    });
  } catch (err) {
    console.error("/api/capture error:", err);
    return NextResponse.json(
      { ok: false, error: (err as Error).message ?? "Internal error" },
      { status: 500 },
    );
  }
}

function pathBoundingBox(
  path: GpsPoint[],
  paddingDeg = 0.005,
): { north: number; south: number; east: number; west: number } {
  let north = -Infinity, south = Infinity, east = -Infinity, west = Infinity;
  for (const p of path) {
    if (p.lat > north) north = p.lat;
    if (p.lat < south) south = p.lat;
    if (p.lng > east) east = p.lng;
    if (p.lng < west) west = p.lng;
  }
  return {
    north: north + paddingDeg,
    south: south - paddingDeg,
    east: east + paddingDeg,
    west: west - paddingDeg,
  };
}
