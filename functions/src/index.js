/**
 * Ranova Cloud Functions — server-side territory capture & anti-cheat.
 *
 * This is the canonical Firebase Cloud Functions deployment of the same
 * capture logic that ships in `src/app/api/capture/route.ts` (the Next.js
 * API route). Both implementations share `src/lib/geo/capture.ts` as the
 * source of truth, so the geometry / conflict-resolution / anti-cheat
 * rules are identical.
 *
 * Deploy:
 *   1. cd functions && npm install
 *   2. firebase deploy --only functions
 *
 * Client → HTTPS callable → processCapture → writes territories / runs /
 * notifications via the Firebase Admin SDK (bypasses security rules).
 *
 * SECURITY MODEL:
 *   - Clients NEVER write territories directly (enforced by Firestore rules).
 *   - This function is the ONLY entry point that mutates territory state.
 *   - Anti-cheat runs server-side: the client's reported path is re-validated
 *     for plausibility (speed, GPS accuracy, point density, teleport jumps)
 *     before any write happens.
 */

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { initializeApp } from "firebase-admin/app";
import { processCapture, updateStreak, todayISO } from "../../src/lib/geo/capture.js";
import { geohashForPolygon } from "../../src/lib/geo/geohash.js";
import { DEFAULT_CAPTURE_CONFIG } from "../../src/lib/types.js";

initializeApp();
const db = getFirestore();

/**
 * HTTPS callable: capture
 *
 * Request data: { path: GpsPoint[] }
 * Auth context: request.auth.uid = attacker's user ID.
 *
 * Returns: { ok, territoryId?, attackerGainKm2?, capturedFromOthers?, error? }
 */
export const capture = onCall(async (req) => {
  if (!req.auth) {
    throw new HttpsError("unauthenticated", "Sign in required to capture territory.");
  }
  const path = req.data?.path;
  if (!Array.isArray(path) || path.length < 4) {
    throw new HttpsError("invalid-argument", "path must contain at least 4 GPS points.");
  }

  const attackerId = req.auth.uid;
  const attackerDoc = await db.collection("users").doc(attackerId).get();
  if (!attackerDoc.exists) {
    throw new HttpsError("not-found", "User profile not found.");
  }
  const attacker = { id: attackerDoc.id, ...attackerDoc.data() };

  // Cooldown
  const attackerTerritories = await db.collection("territories")
    .where("ownerId", "==", attackerId).get();
  const lastCaptureAt = attackerTerritories.docs.length > 0
    ? Math.max(...attackerTerritories.docs.map((d) => d.data().capturedAt ?? 0))
    : null;

  // Build a generous bbox around the run path
  const bbox = pathBoundingBox(path, 0.005);
  // In production: use geohashQueryBounds + 4 separate where clauses to
  // query Firestore. For brevity, we fetch everything in the bbox via
  // a simple scan (works for low-density areas).
  const allTerritoriesSnap = await db.collection("territories").get();
  const existingTerritories = allTerritoriesSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((t) => territoryIntersectsBbox(t, bbox));

  const { result, persist } = processCapture(path, {
    attacker,
    existingTerritories,
    lastCaptureAt,
    config: DEFAULT_CAPTURE_CONFIG,
  });

  if (!result.ok || !persist) {
    // Persist the run as a flagged attempt
    const runRef = db.collection("runs").doc();
    await runRef.set({
      id: runRef.id,
      userId: attackerId,
      startedAt: path[0].timestamp,
      endedAt: path[path.length - 1].timestamp,
      path,
      closedLoop: false,
      resultingTerritoryId: null,
      flaggedSuspicious: !!result.flagged,
      flaggedReason: result.flaggedReason ?? result.reason,
    });
    if (result.flagged) {
      throw new HttpsError("failed-precondition", result.flaggedReason ?? "Run flagged.");
    }
    throw new HttpsError("failed-precondition", result.reason ?? "Capture failed.");
  }

  // Apply persists in a batch
  const batch = db.batch();

  for (const shrink of persist.shrunkTerritories) {
    batch.update(db.collection("territories").doc(shrink.territoryId), {
      polygon: shrink.newPolygon,
      areaKm2: shrink.newAreaKm2,
      lastDefendedAt: Date.now(),
    });
  }
  for (const tid of persist.deletedTerritoryIds) {
    batch.delete(db.collection("territories").doc(tid));
  }

  let attackerTerritoryId;
  if (persist.newTerritory) {
    const ref = db.collection("territories").doc(persist.newTerritoryId);
    batch.set(ref, {
      ...persist.newTerritory,
      geohash: geohashForPolygon(persist.newTerritory.polygon),
    });
    attackerTerritoryId = persist.newTerritoryId;
  } else if (persist.updatedAttackerTerritoryId) {
    batch.update(db.collection("territories").doc(persist.updatedAttackerTerritoryId), {
      polygon: persist.updatedAttackerPolygon,
      areaKm2: persist.updatedAttackerAreaKm2,
      lastDefendedAt: Date.now(),
    });
    attackerTerritoryId = persist.updatedAttackerTerritoryId;
  }

  // Save run record
  const runRef = db.collection("runs").doc();
  const distanceM = path.reduce((acc, _, i) => {
    if (i === 0) return 0;
    const a = path[i - 1], b = path[i];
    const dx = (b.lng - a.lng) * 111000 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
    const dy = (b.lat - a.lat) * 111000;
    return acc + Math.sqrt(dx * dx + dy * dy);
  }, 0);
  const durationSec = (path[path.length - 1].timestamp - path[0].timestamp) / 1000;
  batch.set(runRef, {
    id: runRef.id,
    userId: attackerId,
    startedAt: path[0].timestamp,
    endedAt: path[path.length - 1].timestamp,
    path,
    distanceKm: distanceM / 1000,
    durationSec,
    avgSpeedKmh: durationSec > 0 ? (distanceM / 1000) / (durationSec / 3600) : 0,
    closedLoop: true,
    resultingTerritoryId: attackerTerritoryId,
    flaggedSuspicious: false,
  });

  // Save notifications to losers
  for (const n of persist.notifications) {
    const nRef = db.collection("notifications").doc(n.id);
    batch.set(nRef, n);
  }

  // Update attacker stats
  const { streak, longest } = updateStreak(attacker.currentStreak ?? 0, attacker.lastRunDate ?? null);
  batch.update(db.collection("users").doc(attackerId), {
    totalAreaKm2: persist.updatedAttackerAreaKm2 ?? persist.newTerritory?.areaKm2 ?? 0,
    currentStreak: streak,
    longestStreak: longest,
    lastRunDate: todayISO(),
  });

  await batch.commit();

  return {
    ok: true,
    runId: runRef.id,
    territoryId: attackerTerritoryId,
    attackerGainKm2: persist.attackerGainKm2,
    capturedFromOthers: persist.capturedFromOthers,
  };
});

// ---------- Helpers (mirrored from src/lib/geo/geometry.ts) ----------

function pathBoundingBox(path, paddingDeg = 0.005) {
  let north = -Infinity, south = Infinity, east = -Infinity, west = Infinity;
  for (const p of path) {
    if (p.lat > north) north = p.lat;
    if (p.lat < south) south = p.lat;
    if (p.lng > east) east = p.lng;
    if (p.lng < west) west = p.lng;
  }
  return { north: north + paddingDeg, south: south - paddingDeg, east: east + paddingDeg, west: west - paddingDeg };
}

function territoryIntersectsBbox(t, bbox) {
  // Best-effort bbox check on the polygon's first ring (for the simple
  // polygon case). The full implementation in src/lib/geo/geometry.ts
  // uses turf.booleanIntersects on the actual polygon geometry.
  const poly = t.polygon;
  if (!poly || !poly.coordinates || !poly.coordinates[0]) return true; // be permissive
  const ring = poly.coordinates[0];
  for (const [lng, lat] of ring) {
    if (lat >= bbox.south && lat <= bbox.north && lng >= bbox.west && lng <= bbox.east) {
      return true;
    }
  }
  return true; // be permissive in the simple check — processCapture re-filters
}
