import type {
  GpsPoint,
  Territory,
  CaptureConfig,
  CaptureResult,
  GeoJSONPolygon,
  User,
  AppNotification,
} from "@/lib/types";
import { DEFAULT_CAPTURE_CONFIG } from "@/lib/types";
import {
  buildPolygon,
  simplifyPath,
  polygonAreaKm2,
  polygonCenter,
  polygonsIntersect,
  intersectPolygons,
  unionPolygons,
  subtractPolygons,
  geometryAreaKm2,
  type GeoJSONMultiPolygon,
} from "./geometry";
import { validateRun, isInCooldown } from "./anti-cheat";

export interface CaptureContext {
  attacker: User;
  /** All existing territories that intersect the new loop's bounding box. */
  existingTerritories: Territory[];
  lastCaptureAt: number | null;
  now?: number;
  config?: CaptureConfig;
}

export interface PersistFnInput {
  newTerritory: Territory | null; // null = attacker didn't gain a new polygon (only stole)
  updatedAttackerTerritoryId: string | null;
  updatedAttackerPolygon: GeoJSONPolygon | GeoJSONMultiPolygon | null;
  updatedAttackerAreaKm2: number;
  shrunkTerritories: Array<{ territoryId: string; newPolygon: GeoJSONPolygon | GeoJSONMultiPolygon | null; newAreaKm2: number }>;
  deletedTerritoryIds: string[];
  capturedFromOthers: Array<{ territoryId: string; ownerId: string; areaLostKm2: number }>;
  notifications: AppNotification[];
  attackerGainKm2: number;
}

/**
 * The Ranova capture rule (server-side, in Cloud Function / API route):
 *
 *   Let L = the new loop polygon (attacker's run).
 *   Let A = the attacker's existing territory (may be empty).
 *   Let O_i = each other player's territory that intersects L.
 *
 *   For each O_i: shrink it by subtracting L  →  O_i' = O_i - L.
 *                 record areaLostKm2 = area(O_i) - area(O_i').
 *                 if O_i' has zero area, delete the territory.
 *
 *   Attacker's new territory = union(A, L). If the attacker already has a
 *   territory, replace its polygon with union(A, L); otherwise create a new
 *   territory.
 *
 *   Note: the loop L is "fully overwriting" the enclosed area. The attacker
 *   gains L ∪ A; every other player loses L ∩ O_i.
 *
 * Anti-cheat runs first; if the run is flagged, no territory changes occur.
 */
export function processCapture(
  rawPath: GpsPoint[],
  ctx: CaptureContext,
): { result: CaptureResult; persist?: PersistFnInput } {
  const config = ctx.config ?? DEFAULT_CAPTURE_CONFIG;
  const now = ctx.now ?? Date.now();

  // ----- 1. Anti-cheat -----
  const ac = validateRun(rawPath, config);
  if (!ac.ok) {
    return {
      result: {
        ok: false,
        flagged: true,
        flaggedReason: ac.reason,
      },
    };
  }

  // ----- 2. Cooldown -----
  if (isInCooldown(ctx.lastCaptureAt, now, config)) {
    return {
      result: {
        ok: false,
        reason: "Capture cooldown active",
      },
    };
  }

  // ----- 3. Build + simplify the loop polygon -----
  const simplified = simplifyPath(ac.cleanedPath, config.pathSimplificationToleranceM);
  const loop = buildPolygon(simplified);
  if (!loop) {
    return {
      result: {
        ok: false,
        reason: "Could not build a polygon from the path",
      },
    };
  }

  const loopArea = polygonAreaKm2(loop);
  if (loopArea < config.minEnclosedAreaKm2) {
    return {
      result: {
        ok: false,
        reason: `Enclosed area ${loopArea.toFixed(5)} km² below minimum ${config.minEnclosedAreaKm2} km²`,
      },
    };
  }

  // ----- 4. Find conflicting territories -----
  const conflicts = ctx.existingTerritories.filter(
    (t) => t.ownerId !== ctx.attacker.id && polygonsIntersect(t.polygon, loop),
  );

  // ----- 5. Shrink each conflicting territory by L -----
  const shrunkTerritories: PersistFnInput["shrunkTerritories"] = [];
  const deletedTerritoryIds: string[] = [];
  const capturedFromOthers: PersistFnInput["capturedFromOthers"] = [];
  const notifications: AppNotification[] = [];

  for (const t of conflicts) {
    const beforeArea = t.areaKm2;
    const after = subtractPolygons(t.polygon, loop);
    const afterArea = geometryAreaKm2(after);
    if (afterArea < 0.00001) {
      // effectively zero — territory fully consumed
      deletedTerritoryIds.push(t.id);
      capturedFromOthers.push({
        territoryId: t.id,
        ownerId: t.ownerId,
        areaLostKm2: beforeArea,
      });
      notifications.push({
        id: `n_${now}_${t.id}_${Math.random().toString(36).slice(2, 8)}`,
        userId: t.ownerId,
        type: "territory_lost",
        title: "You lost territory!",
        body: `${ctx.attacker.displayName} captured ${beforeArea.toFixed(4)} km² of your land.`,
        payload: { territoryId: t.id, attackerId: ctx.attacker.id },
        read: false,
        createdAt: now,
      });
    } else if (after && after.type === "Polygon") {
      shrunkTerritories.push({
        territoryId: t.id,
        newPolygon: after,
        newAreaKm2: afterArea,
      });
      capturedFromOthers.push({
        territoryId: t.id,
        ownerId: t.ownerId,
        areaLostKm2: beforeArea - afterArea,
      });
      notifications.push({
        id: `n_${now}_${t.id}_${Math.random().toString(36).slice(2, 8)}`,
        userId: t.ownerId,
        type: "territory_lost",
        title: "You lost part of your territory",
        body: `${ctx.attacker.displayName} captured ${(beforeArea - afterArea).toFixed(4)} km² of your land.`,
        payload: { territoryId: t.id, attackerId: ctx.attacker.id },
        read: false,
        createdAt: now,
      });
    } else if (after && after.type === "MultiPolygon") {
      // Multipolygon result — store as multipolygon (territories can be fragmented)
      shrunkTerritories.push({
        territoryId: t.id,
        newPolygon: after,
        newAreaKm2: afterArea,
      });
      capturedFromOthers.push({
        territoryId: t.id,
        ownerId: t.ownerId,
        areaLostKm2: beforeArea - afterArea,
      });
      notifications.push({
        id: `n_${now}_${t.id}_${Math.random().toString(36).slice(2, 8)}`,
        userId: t.ownerId,
        type: "territory_lost",
        title: "You lost part of your territory",
        body: `${ctx.attacker.displayName} captured ${(beforeArea - afterArea).toFixed(4)} km² of your land.`,
        payload: { territoryId: t.id, attackerId: ctx.attacker.id },
        read: false,
        createdAt: now,
      });
    }
  }

  // ----- 6. Compute attacker's new territory = union(A, L) -----
  const attackerExisting = ctx.existingTerritories.find((t) => t.ownerId === ctx.attacker.id);
  let updatedAttackerPolygon: GeoJSONPolygon | GeoJSONMultiPolygon | null;
  let updatedAttackerTerritoryId: string | null;
  let attackerGainKm2: number;
  let newTerritory: Territory | null = null;

  if (attackerExisting) {
    const unioned = unionPolygons(attackerExisting.polygon, loop);
    if (!unioned) {
      // union failed — treat as just the loop
      updatedAttackerPolygon = loop;
    } else {
      updatedAttackerPolygon = unioned;
    }
    updatedAttackerTerritoryId = attackerExisting.id;
    const beforeArea = attackerExisting.areaKm2;
    const afterArea = geometryAreaKm2(updatedAttackerPolygon);
    attackerGainKm2 = Math.max(0, afterArea - beforeArea);
  } else {
    // No existing territory — create a new one
    updatedAttackerPolygon = loop;
    updatedAttackerTerritoryId = `t_${now}_${ctx.attacker.id}_${Math.random().toString(36).slice(2, 8)}`;
    const center = polygonCenter(loop);
    newTerritory = {
      id: updatedAttackerTerritoryId,
      ownerId: ctx.attacker.id,
      ownerName: ctx.attacker.displayName,
      polygon: loop,
      areaKm2: loopArea,
      capturedAt: now,
      lastDefendedAt: now,
      geohash: "",
      center,
    };
    attackerGainKm2 = loopArea;
  }

  const persist: PersistFnInput = {
    newTerritory,
    updatedAttackerTerritoryId,
    updatedAttackerPolygon,
    updatedAttackerAreaKm2: geometryAreaKm2(updatedAttackerPolygon),
    shrunkTerritories,
    deletedTerritoryIds,
    capturedFromOthers,
    notifications,
    attackerGainKm2,
  };

  return {
    result: {
      ok: true,
      newTerritory: newTerritory ?? undefined,
      capturedFromOthers,
      attackerGainKm2,
    },
    persist,
  };
}

// ---------- Helpers for streak updates ----------

export function todayISO(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Update streak based on lastRunDate.
 * - If lastRunDate is today: no change.
 * - If lastRunDate is yesterday: +1.
 * - Otherwise: reset to 1.
 */
export function updateStreak(
  currentStreak: number,
  lastRunDate: string | null,
  now: Date = new Date(),
): { streak: number; longest: number } {
  const today = todayISO(now);
  if (lastRunDate === today) {
    return { streak: currentStreak, longest: currentStreak };
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yISO = todayISO(yesterday);
  let newStreak: number;
  if (lastRunDate === yISO) {
    newStreak = currentStreak + 1;
  } else {
    newStreak = 1;
  }
  return {
    streak: newStreak,
    longest: Math.max(newStreak, currentStreak),
  };
}
