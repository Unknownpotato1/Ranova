// Unit tests for the capture logic — conflict resolution between players.
// Run with: bun test tests/capture.test.ts

import { test, expect, describe } from "bun:test";
import { processCapture, updateStreak, todayISO } from "@/lib/geo/capture";
import { validateRun, isInCooldown, cooldownRemainingSec } from "@/lib/geo/anti-cheat";
import { buildPolygon, polygonAreaKm2 } from "@/lib/geo/geometry";
import type { GpsPoint, Territory, User, GeoJSONPolygon, CaptureConfig } from "@/lib/types";
import { DEFAULT_CAPTURE_CONFIG } from "@/lib/types";

function makeGpsPoint(lat: number, lng: number, t = 0, acc = 10): GpsPoint {
  return { lat, lng, timestamp: t, accuracy: acc };
}

function squareAt(lat: number, lng: number, sideM: number): GeoJSONPolygon {
  const dLat = sideM / 111000;
  const dLng = sideM / (111000 * Math.cos((lat * Math.PI) / 180));
  return {
    type: "Polygon",
    coordinates: [[
      [lng - dLng / 2, lat - dLat / 2],
      [lng + dLng / 2, lat - dLat / 2],
      [lng + dLng / 2, lat + dLat / 2],
      [lng - dLng / 2, lat + dLat / 2],
      [lng - dLng / 2, lat - dLat / 2],
    ]],
  };
}

function makeUser(id: string, displayName = "Test"): User {
  return {
    id,
    displayName,
    email: `${id}@test.com`,
    photoURL: null,
    totalAreaKm2: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastRunDate: null,
    createdAt: Date.now(),
  };
}

function makeTerritory(
  id: string,
  ownerId: string,
  ownerName: string,
  poly: GeoJSONPolygon,
): Territory {
  return {
    id,
    ownerId,
    ownerName,
    polygon: poly,
    areaKm2: polygonAreaKm2(poly),
    capturedAt: Date.now() - 86400000,
    lastDefendedAt: Date.now() - 86400000,
    geohash: "",
    center: { lat: 40, lng: -74 },
  };
}

/**
 * Build a synthetic run path: a square loop of `sideM` meters centered at
 * (lat, lng).  Path length = 4 × sideM, enclosed area = sideM².
 * Samples are spaced to simulate an easy jog (4 m/s ≈ 14.4 km/h).
 */
function makeSquareRunPath(lat: number, lng: number, sideM: number, samplesPerSide = 8): GpsPoint[] {
  const dLat = sideM / 111000;
  const dLng = sideM / (111000 * Math.cos((lat * Math.PI) / 180));
  const corners = [
    { lat: lat - dLat / 2, lng: lng - dLng / 2 },
    { lat: lat - dLat / 2, lng: lng + dLng / 2 },
    { lat: lat + dLat / 2, lng: lng + dLng / 2 },
    { lat: lat + dLat / 2, lng: lng - dLng / 2 },
    { lat: lat - dLat / 2, lng: lng - dLng / 2 }, // close
  ];
  const pts: GpsPoint[] = [];
  let t = 0;
  const sampleIntervalSec = (sideM / samplesPerSide) / 4; // 4 m/s jog
  const sampleIntervalMs = Math.round(sampleIntervalSec * 1000);
  for (let i = 0; i < corners.length - 1; i++) {
    const a = corners[i];
    const b = corners[i + 1];
    for (let j = 0; j < samplesPerSide; j++) {
      const f = j / samplesPerSide;
      pts.push({
        lat: a.lat + (b.lat - a.lat) * f,
        lng: a.lng + (b.lng - a.lng) * f,
        timestamp: t,
        accuracy: 8,
      });
      t += sampleIntervalMs;
    }
  }
  pts.push({ ...corners[0], timestamp: t, accuracy: 8 });
  return pts;
}

const TEST_CONFIG: CaptureConfig = {
  ...DEFAULT_CAPTURE_CONFIG,
  minLoopDistanceM: 200, // easier to satisfy in tests
  minEnclosedAreaKm2: 0.001,
  minPointsPerMinute: 2,
  captureCooldownSec: 0, // disable cooldown in tests
};

describe("anti-cheat", () => {
  test("rejects path with too few points", () => {
    const r = validateRun([makeGpsPoint(40, -74, 0), makeGpsPoint(41, -74, 1000)], TEST_CONFIG);
    expect(r.ok).toBe(false);
    expect(r.flagged).toBe(true);
  });
  test("rejects high-accuracy filter removing too many points", () => {
    const pts: GpsPoint[] = [];
    for (let i = 0; i < 10; i++) {
      pts.push({ lat: 40 + i * 0.0001, lng: -74, timestamp: i * 5000, accuracy: 100 });
    }
    const r = validateRun(pts, TEST_CONFIG);
    expect(r.ok).toBe(false);
  });
  test("rejects impossible speed", () => {
    const pts: GpsPoint[] = [];
    // 100 km in 1 second
    pts.push(makeGpsPoint(40, -74, 0, 5));
    pts.push(makeGpsPoint(40.5, -74, 1000, 5)); // ~55km in 1s
    pts.push(makeGpsPoint(40.6, -74, 2000, 5));
    pts.push(makeGpsPoint(40.7, -74, 3000, 5));
    pts.push(makeGpsPoint(40, -74, 4000, 5)); // back to start (teleport back)
    const r = validateRun(pts, TEST_CONFIG);
    expect(r.ok).toBe(false);
    expect(r.flagged).toBe(true);
  });
  test("rejects teleport jumps", () => {
    // Build a slow path of points along a 30m line (jog pace 2 m/s)
    const pts: GpsPoint[] = [];
    const n = 20;
    for (let i = 0; i < n; i++) {
      pts.push({
        lat: 40 + i * 0.00003, // ~3.3m per step
        lng: -74,
        timestamp: i * 1500, // 1.5s per step → ~2.2 m/s
        accuracy: 8,
      });
    }
    // Insert a single 800m teleport in the middle (with the same time interval)
    pts[10] = { lat: 40 + 0.007, lng: -74, timestamp: pts[10].timestamp, accuracy: 8 };
    const r = validateRun(pts, TEST_CONFIG, { maxJumpM: 500 });
    expect(r.ok).toBe(false);
    expect(r.flagged).toBe(true);
    expect(r.reason).toMatch(/teleport/i);
  });
  test("accepts a normal walking path", () => {
    const pts = makeSquareRunPath(40, -74, 250, 6);
    const r = validateRun(pts, TEST_CONFIG);
    expect(r.ok).toBe(true);
  });
  test("cooldown logic", () => {
    const now = Date.now();
    expect(isInCooldown(null, now, TEST_CONFIG)).toBe(false);
    expect(isInCooldown(now - 1000, now, { ...TEST_CONFIG, captureCooldownSec: 300 })).toBe(true);
    expect(isInCooldown(now - 600000, now, { ...TEST_CONFIG, captureCooldownSec: 300 })).toBe(false);
    expect(cooldownRemainingSec(now - 1000, now, { ...TEST_CONFIG, captureCooldownSec: 300 })).toBeGreaterThan(290);
  });
});

describe("processCapture — self-capture (no conflicts)", () => {
  test("creates a new territory when attacker has none", () => {
    const attacker = makeUser("attacker1", "Alice");
    const path = makeSquareRunPath(40, -74, 300, 6);
    const { result, persist } = processCapture(path, {
      attacker,
      existingTerritories: [],
      lastCaptureAt: null,
      config: TEST_CONFIG,
    });
    expect(result.ok).toBe(true);
    expect(persist).toBeDefined();
    expect(persist!.newTerritory).toBeDefined();
    expect(persist!.newTerritory!.ownerId).toBe("attacker1");
    expect(persist!.capturedFromOthers).toHaveLength(0);
    expect(persist!.attackerGainKm2).toBeGreaterThan(0);
  });
});

describe("processCapture — conflict resolution", () => {
  test("shrinks a rival's territory when overlap is partial", () => {
    const attacker = makeUser("attacker1", "Alice");
    const defenderPoly = squareAt(40, -74, 400); // 400m square
    const defender = makeTerritory("t_def", "defender1", "Bob", defenderPoly);
    // Attacker runs a 300m square centered slightly offset so it overlaps
    const path = makeSquareRunPath(40.0005, -74, 300, 6);
    const { result, persist } = processCapture(path, {
      attacker,
      existingTerritories: [defender],
      lastCaptureAt: null,
      config: TEST_CONFIG,
    });
    expect(result.ok).toBe(true);
    expect(persist!.shrunkTerritories.length).toBe(1);
    expect(persist!.shrunkTerritories[0].territoryId).toBe("t_def");
    expect(persist!.shrunkTerritories[0].newAreaKm2).toBeLessThan(defender.areaKm2);
    expect(persist!.capturedFromOthers.length).toBe(1);
    expect(persist!.capturedFromOthers[0].areaLostKm2).toBeGreaterThan(0);
    expect(persist!.notifications.length).toBe(1);
    expect(persist!.notifications[0].type).toBe("territory_lost");
  });

  test("fully consumes a rival's territory when overlap is complete", () => {
    const attacker = makeUser("attacker1", "Alice");
    const defenderPoly = squareAt(40, -74, 200); // smaller territory inside attacker's loop
    const defender = makeTerritory("t_def", "defender1", "Bob", defenderPoly);
    // Attacker runs a 500m square that fully encloses defender's 200m square
    const path = makeSquareRunPath(40, -74, 500, 8);
    const { result, persist } = processCapture(path, {
      attacker,
      existingTerritories: [defender],
      lastCaptureAt: null,
      config: TEST_CONFIG,
    });
    expect(result.ok).toBe(true);
    expect(persist!.deletedTerritoryIds).toContain("t_def");
    expect(persist!.capturedFromOthers[0].areaLostKm2).toBeCloseTo(defender.areaKm2, 5);
  });

  test("unions attacker's existing territory with new loop", () => {
    const attacker = makeUser("attacker1", "Alice");
    const existingPoly = squareAt(40, -74, 300);
    const existing = makeTerritory("t_self", "attacker1", "Alice", existingPoly);
    // Attacker runs a new 300m square offset to the NE
    const path = makeSquareRunPath(40.0008, -73.999, 300, 6);
    const { result, persist } = processCapture(path, {
      attacker,
      existingTerritories: [existing],
      lastCaptureAt: null,
      config: TEST_CONFIG,
    });
    expect(result.ok).toBe(true);
    expect(persist!.updatedAttackerTerritoryId).toBe("t_self");
    expect(persist!.updatedAttackerAreaKm2).toBeGreaterThan(existing.areaKm2);
    expect(persist!.newTerritory).toBeNull(); // not creating new — updating existing
  });

  test("rejects run with too-small enclosed area", () => {
    const attacker = makeUser("attacker1", "Alice");
    // 30m square — area = 900 m² = 0.0009 km², below default 0.005 km²
    const path = makeSquareRunPath(40, -74, 30, 6);
    const strictConfig: CaptureConfig = {
      ...DEFAULT_CAPTURE_CONFIG,
      minLoopDistanceM: 100,
      minEnclosedAreaKm2: 0.005,
      minPointsPerMinute: 2,
      captureCooldownSec: 0,
    };
    const { result } = processCapture(path, {
      attacker,
      existingTerritories: [],
      lastCaptureAt: null,
      config: strictConfig,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/area/i);
  });

  test("rejects when cooldown is active", () => {
    const attacker = makeUser("attacker1", "Alice");
    const path = makeSquareRunPath(40, -74, 300, 6);
    const cooldownConfig: CaptureConfig = { ...TEST_CONFIG, captureCooldownSec: 600 };
    const { result } = processCapture(path, {
      attacker,
      existingTerritories: [],
      lastCaptureAt: Date.now() - 1000, // 1 second ago
      config: cooldownConfig,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/cooldown/i);
  });

  test("handles multiple defenders in one capture", () => {
    const attacker = makeUser("attacker1", "Alice");
    const d1 = makeTerritory("t1", "def1", "Bob", squareAt(40.0005, -74, 200));
    const d2 = makeTerritory("t2", "def2", "Carol", squareAt(40, -73.9995, 200));
    const d3 = makeTerritory("t3", "def3", "Dan", squareAt(40.05, -74, 200)); // far away, no conflict
    const path = makeSquareRunPath(40, -74, 600, 8);
    const { result, persist } = processCapture(path, {
      attacker,
      existingTerritories: [d1, d2, d3],
      lastCaptureAt: null,
      config: TEST_CONFIG,
    });
    expect(result.ok).toBe(true);
    const affectedCount = persist!.shrunkTerritories.length + persist!.deletedTerritoryIds.length;
    expect(affectedCount).toBe(2); // d1 and d2 affected, d3 untouched
    expect(persist!.notifications.length).toBe(2);
  });
});

describe("updateStreak", () => {
  test("keeps streak if last run was today", () => {
    const today = new Date("2026-01-15T12:00:00");
    const r = updateStreak(5, "2026-01-15", today);
    expect(r.streak).toBe(5);
  });
  test("increments streak if last run was yesterday", () => {
    const today = new Date("2026-01-15T12:00:00");
    const r = updateStreak(5, "2026-01-14", today);
    expect(r.streak).toBe(6);
    expect(r.longest).toBe(6);
  });
  test("resets streak to 1 if last run was older", () => {
    const today = new Date("2026-01-15T12:00:00");
    const r = updateStreak(5, "2026-01-10", today);
    expect(r.streak).toBe(1);
  });
  test("starts streak at 1 if no previous run", () => {
    const today = new Date("2026-01-15T12:00:00");
    const r = updateStreak(0, null, today);
    expect(r.streak).toBe(1);
    expect(r.longest).toBe(1);
  });
  test("preserves longest streak record", () => {
    const today = new Date("2026-01-15T12:00:00");
    const r = updateStreak(10, "2026-01-14", today);
    expect(r.streak).toBe(11);
    expect(r.longest).toBe(11);
  });
  test("preserves longest when streak resets", () => {
    const today = new Date("2026-01-15T12:00:00");
    const r = updateStreak(10, "2026-01-10", today);
    expect(r.streak).toBe(1);
    expect(r.longest).toBe(10);
  });
});

describe("todayISO", () => {
  test("formats date as YYYY-MM-DD", () => {
    const d = new Date("2026-01-15T12:00:00");
    expect(todayISO(d)).toBe("2026-01-15");
  });
});
