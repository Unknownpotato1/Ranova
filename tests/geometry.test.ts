// Unit tests for the geometry module — polygon intersection edge cases.
// Run with: bun test tests/geometry.test.ts

import { test, expect, describe } from "bun:test";
import {
  buildPolygon,
  polygonAreaKm2,
  polygonsIntersect,
  intersectPolygons,
  unionPolygons,
  subtractPolygons,
  geometryAreaKm2,
  haversineMeters,
  pathDistanceMeters,
  checkLoopClosure,
  simplifyPath,
  polygonCenter,
  polygonBoundingBox,
  bboxIntersect,
  polygonIntersectsBbox,
  type BoundingBox,
} from "@/lib/geo/geometry";
import type { GpsPoint, GeoJSONPolygon } from "@/lib/types";

function makeGpsPoint(lat: number, lng: number, t = 0, acc = 10): GpsPoint {
  return { lat, lng, timestamp: t, accuracy: acc };
}

// Build a square polygon of given side length (in meters) centered at (lat, lng)
function squareAt(lat: number, lng: number, sideM: number): GeoJSONPolygon {
  // Approximate degree offsets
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

describe("haversineMeters", () => {
  test("distance between identical points is 0", () => {
    expect(haversineMeters({ lat: 40, lng: -74 }, { lat: 40, lng: -74 })).toBe(0);
  });
  test("distance between known points (rough check)", () => {
    // ~1 degree latitude ≈ 111km
    const d = haversineMeters({ lat: 40, lng: -74 }, { lat: 41, lng: -74 });
    expect(d).toBeGreaterThan(110000);
    expect(d).toBeLessThan(112000);
  });
  test("path distance sums segments", () => {
    const pts = [
      makeGpsPoint(40, -74, 0),
      makeGpsPoint(40.001, -74, 1000),
      makeGpsPoint(40.001, -74.001, 2000),
    ];
    const d = pathDistanceMeters(pts);
    expect(d).toBeGreaterThan(150);
    expect(d).toBeLessThan(250);
  });
});

describe("buildPolygon", () => {
  test("returns null for too few points", () => {
    expect(buildPolygon([makeGpsPoint(40, -74, 0)])).toBeNull();
    expect(buildPolygon([makeGpsPoint(40, -74, 0), makeGpsPoint(41, -74, 1)])).toBeNull();
  });
  test("closes the ring if not already closed", () => {
    const pts = [
      makeGpsPoint(40, -74, 0),
      makeGpsPoint(40.001, -74, 1000),
      makeGpsPoint(40.001, -74.001, 2000),
      makeGpsPoint(40, -74.001, 3000),
    ];
    const poly = buildPolygon(pts);
    expect(poly).not.toBeNull();
    const ring = poly!.coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
  });
});

describe("polygonAreaKm2", () => {
  test("computes area of a known square", () => {
    const poly = squareAt(40, -74, 500); // 500m × 500m
    const area = polygonAreaKm2(poly);
    // 500m × 500m = 250,000 m² = 0.25 km²
    expect(area).toBeGreaterThan(0.24);
    expect(area).toBeLessThan(0.26);
  });
});

describe("polygon boolean ops — intersection edge cases", () => {
  test("disjoint polygons do not intersect", () => {
    const a = squareAt(40, -74, 200);
    const b = squareAt(40.01, -74, 200); // ~1.1km away
    expect(polygonsIntersect(a, b)).toBe(false);
  });
  test("overlapping polygons intersect", () => {
    const a = squareAt(40, -74, 500);
    const b = squareAt(40.001, -74, 500); // offset by ~111m
    expect(polygonsIntersect(a, b)).toBe(true);
  });
  test("fully contained polygon intersects", () => {
    const outer = squareAt(40, -74, 1000);
    const inner = squareAt(40, -74, 200);
    expect(polygonsIntersect(outer, inner)).toBe(true);
  });
  test("intersectPolygons returns the intersection area", () => {
    const a = squareAt(40, -74, 500);
    const b = squareAt(40.0005, -74, 500); // offset by ~55m, so ~445m × 500m overlap
    const inter = intersectPolygons(a, b);
    expect(inter).not.toBeNull();
    const area = geometryAreaKm2(inter);
    // Overlap is roughly 445m × 500m = 222,500 m²
    expect(area).toBeGreaterThan(0.2);
    expect(area).toBeLessThan(0.25);
  });
  test("intersectPolygons returns null for disjoint", () => {
    const a = squareAt(40, -74, 100);
    const b = squareAt(40.05, -74, 100);
    expect(intersectPolygons(a, b)).toBeNull();
  });
});

describe("polygon boolean ops — union", () => {
  test("union of overlapping polygons is larger than either", () => {
    const a = squareAt(40, -74, 500);
    const b = squareAt(40.0005, -74, 500);
    const u = unionPolygons(a, b);
    expect(u).not.toBeNull();
    const area = geometryAreaKm2(u);
    const aArea = polygonAreaKm2(a);
    const bArea = polygonAreaKm2(b);
    expect(area).toBeGreaterThan(Math.max(aArea, bArea));
    expect(area).toBeLessThan(aArea + bArea); // not just sum, since they overlap
  });
});

describe("polygon boolean ops — subtraction", () => {
  test("subtracting the whole polygon yields null", () => {
    const a = squareAt(40, -74, 500);
    const b = squareAt(40, -74, 1000); // b contains a
    const diff = subtractPolygons(a, b);
    expect(diff).toBeNull();
  });
  test("subtracting a corner leaves a smaller polygon", () => {
    const a = squareAt(40, -74, 500);
    const b = squareAt(40 + 0.0005, -74 + 0.0005, 500); // overlaps top-right corner
    const diff = subtractPolygons(a, b);
    expect(diff).not.toBeNull();
    const area = geometryAreaKm2(diff);
    const aArea = polygonAreaKm2(a);
    expect(area).toBeGreaterThan(0);
    expect(area).toBeLessThan(aArea);
  });
  test("subtraction can produce a multipolygon", () => {
    // Place a square "bite" in the middle of a long thin rectangle.
    const rect: GeoJSONPolygon = {
      type: "Polygon",
      coordinates: [[
        [-74.01, 40],
        [-73.99, 40],
        [-73.99, 40.001],
        [-74.01, 40.001],
        [-74.01, 40],
      ]],
    };
    const bite = squareAt(40.0005, -74, 100);
    const diff = subtractPolygons(rect, bite);
    expect(diff).not.toBeNull();
    // Should be either a Polygon or MultiPolygon
    expect(["Polygon", "MultiPolygon"]).toContain(diff!.type);
  });
});

describe("loop closure", () => {
  test("rejects paths shorter than minimum distance", () => {
    const pts = [
      makeGpsPoint(40, -74, 0),
      makeGpsPoint(40.0001, -74, 1000),
      makeGpsPoint(40.0001, -74.0001, 2000),
      makeGpsPoint(40, -74, 3000), // back to start
    ];
    const r = checkLoopClosure(pts);
    expect(r.closed).toBe(false);
  });
  test("detects closed loop when returning to start", () => {
    // Build a ~500m square loop
    const pts = [
      makeGpsPoint(40, -74, 0),
      makeGpsPoint(40.001, -74, 60000), // 111m east
      makeGpsPoint(40.001, -73.998, 120000), // 178m north
      makeGpsPoint(40, -73.998, 180000), // back west
      makeGpsPoint(40, -74, 240000), // back to start (within 25m? actually exactly 0)
    ];
    const r = checkLoopClosure(pts);
    expect(r.closed).toBe(true);
  });
});

describe("simplifyPath", () => {
  test("reduces point count while preserving shape", () => {
    const pts: GpsPoint[] = [];
    for (let i = 0; i < 100; i++) {
      pts.push(makeGpsPoint(40 + i * 0.0001, -74, i * 1000));
    }
    const simplified = simplifyPath(pts, 5);
    expect(simplified.length).toBeLessThan(pts.length);
    expect(simplified.length).toBeGreaterThan(2);
  });
});

describe("bounding box", () => {
  test("polygonBoundingBox computes correct corners", () => {
    const poly: GeoJSONPolygon = {
      type: "Polygon",
      coordinates: [[
        [-74.01, 40.00],
        [-73.99, 40.00],
        [-73.99, 40.02],
        [-74.01, 40.02],
        [-74.01, 40.00],
      ]],
    };
    const bb = polygonBoundingBox(poly);
    expect(bb.west).toBeCloseTo(-74.01);
    expect(bb.east).toBeCloseTo(-73.99);
    expect(bb.south).toBeCloseTo(40.00);
    expect(bb.north).toBeCloseTo(40.02);
  });
  test("bboxIntersect detects overlap", () => {
    const a: BoundingBox = { north: 41, south: 40, east: -73, west: -74 };
    const b: BoundingBox = { north: 40.5, south: 39.5, east: -73.5, west: -74.5 };
    expect(bboxIntersect(a, b)).toBe(true);
  });
  test("bboxIntersect detects non-overlap", () => {
    const a: BoundingBox = { north: 41, south: 40, east: -73, west: -74 };
    const b: BoundingBox = { north: 39, south: 38, east: -73, west: -74 };
    expect(bboxIntersect(a, b)).toBe(false);
  });
  test("polygonIntersectsBbox works for contained polygons", () => {
    const poly = squareAt(40, -74, 100);
    const bbox: BoundingBox = { north: 41, south: 39, east: -73, west: -75 };
    expect(polygonIntersectsBbox(poly, bbox)).toBe(true);
  });
});

describe("polygonCenter", () => {
  test("returns the centroid of a square", () => {
    const poly = squareAt(40, -74, 500);
    const c = polygonCenter(poly);
    expect(c.lat).toBeCloseTo(40, 4);
    expect(c.lng).toBeCloseTo(-74, 4);
  });
});
