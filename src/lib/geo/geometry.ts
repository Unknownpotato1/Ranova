import * as turf from "@turf/turf";
import type {
  Feature,
  Polygon,
  MultiPolygon,
  FeatureCollection,
} from "geojson";
import type {
  GpsPoint,
  GeoJSONPolygon,
  LatLng,
  CaptureConfig,
} from "@/lib/types";
import { DEFAULT_CAPTURE_CONFIG } from "@/lib/types";

// ---------- Conversions ----------

export function gpsPointsToLatLng(points: GpsPoint[]): LatLng[] {
  return points.map((p) => ({ lat: p.lat, lng: p.lng }));
}

/** Build a polygon feature from a closed GpsPoint path. Returns null if too few points. */
export function gpsPointsToLineString(points: GpsPoint[]): Feature<Polygon> | null {
  if (points.length < 2) return null;
  const coords = points.map((p) => [p.lng, p.lat] as [number, number]);
  // Close the ring
  if (
    coords[0][0] !== coords[coords.length - 1][0] ||
    coords[0][1] !== coords[coords.length - 1][1]
  ) {
    coords.push(coords[0]);
  }
  return turf.polygon([coords]);
}

// ---------- Distance helpers ----------

/** Haversine distance in meters between two LatLng points. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const from = turf.point([a.lng, a.lat]);
  const to = turf.point([b.lng, b.lat]);
  const d = turf.distance(from, to, { units: "meters" });
  return d;
}

/** Total path distance in meters. */
export function pathDistanceMeters(points: GpsPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(
      { lat: points[i - 1].lat, lng: points[i - 1].lng },
      { lat: points[i].lat, lng: points[i].lng },
    );
  }
  return total;
}

// ---------- Loop closure detection ----------

export interface LoopClosureCheck {
  closed: boolean;
  reason?: string;
  distanceToStartM: number;
}

/**
 * Loop is "closed" when the current position comes within `loopClosureRadiusM`
 * of the start point AND the path exceeds `minLoopDistanceM`.
 */
export function checkLoopClosure(
  points: GpsPoint[],
  config: CaptureConfig = DEFAULT_CAPTURE_CONFIG,
): LoopClosureCheck {
  if (points.length < 4) {
    return { closed: false, reason: "Path too short", distanceToStartM: Infinity };
  }
  const start = { lat: points[0].lat, lng: points[0].lng };
  const current = { lat: points[points.length - 1].lat, lng: points[points.length - 1].lng };
  const dist = haversineMeters(start, current);
  const total = pathDistanceMeters(points);

  if (total < config.minLoopDistanceM) {
    return {
      closed: false,
      reason: `Need ${config.minLoopDistanceM}m, have ${Math.round(total)}m`,
      distanceToStartM: dist,
    };
  }
  if (dist > config.loopClosureRadiusM) {
    return {
      closed: false,
      reason: `${Math.round(dist)}m from start (need <${config.loopClosureRadiusM}m)`,
      distanceToStartM: dist,
    };
  }
  return { closed: true, distanceToStartM: dist };
}

// ---------- Path simplification (Douglas-Peucker via turf) ----------

export function simplifyPath(
  points: GpsPoint[],
  toleranceM: number = DEFAULT_CAPTURE_CONFIG.pathSimplificationToleranceM,
): GpsPoint[] {
  if (points.length < 3) return points;
  const line = turf.lineString(points.map((p) => [p.lng, p.lat]));
  const simplified = turf.simplify(line, {
    tolerance: toleranceM / 100000, // turf uses degrees; ~1 deg ≈ 111km
    highQuality: true,
    mutate: false,
  });
  const coords = simplified.geometry.coordinates as [number, number][];
  // Map back to GpsPoint using nearest original point in time (approximation: same index order preserved)
  // Simplified path coordinates preserve order, so we approximate metadata from the closest original point.
  const result: GpsPoint[] = coords.map((c) => {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let j = 0; j < points.length; j++) {
      const d = Math.pow(points[j].lng - c[0], 2) + Math.pow(points[j].lat - c[1], 2);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = j;
      }
    }
    return {
      lat: c[1],
      lng: c[0],
      timestamp: points[bestIdx].timestamp,
      accuracy: points[bestIdx].accuracy,
    };
  });
  // Ensure closed ring
  if (result.length > 0) {
    const first = result[0];
    const last = result[result.length - 1];
    if (first.lat !== last.lat || first.lng !== last.lng) {
      result.push({ ...first });
    }
  }
  return result;
}

// ---------- Polygon creation + area ----------

/** Build a clean GeoJSON Polygon from a closed GpsPoint path. */
export function buildPolygon(points: GpsPoint[]): GeoJSONPolygon | null {
  if (points.length < 4) return null;
  const ring: [number, number][] = points.map((p) => [p.lng, p.lat]);
  // Ensure closed
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([...first]);
  }
  return {
    type: "Polygon",
    coordinates: [ring],
  };
}

export function polygonAreaKm2(poly: GeoJSONPolygon): number {
  const feature = turf.polygon(poly.coordinates as [number, number][][]);
  return turf.area(feature) / 1_000_000; // m² → km²
}

export function polygonCenter(poly: GeoJSONPolygon): LatLng {
  const feature = turf.polygon(poly.coordinates as [number, number][][]);
  const c = turf.centerOfMass(feature);
  const [lng, lat] = c.geometry.coordinates;
  return { lat, lng };
}

// ---------- Boolean geometry ops ----------

export interface GeoJSONMultiPolygon {
  type: "MultiPolygon";
  coordinates: [number, number][][][];
}

export function polygonsIntersect(
  a: GeoJSONPolygon,
  b: GeoJSONPolygon,
): boolean {
  try {
    const fa = turf.polygon(a.coordinates as [number, number][][]);
    const fb = turf.polygon(b.coordinates as [number, number][][]);
    return turf.booleanIntersects(fa, fb);
  } catch {
    return false;
  }
}

export function polygonsOverlap(
  a: GeoJSONPolygon,
  b: GeoJSONPolygon,
): boolean {
  try {
    const fa = turf.polygon(a.coordinates as [number, number][][]);
    const fb = turf.polygon(b.coordinates as [number, number][][]);
    return turf.booleanOverlap(fa, fb);
  } catch {
    return false;
  }
}

/** Returns a polygon or multipolygon of the intersection, or null if no overlap. */
export function intersectPolygons(
  a: GeoJSONPolygon,
  b: GeoJSONPolygon,
): GeoJSONPolygon | GeoJSONMultiPolygon | null {
  try {
    const fa = turf.polygon(a.coordinates as [number, number][][]);
    const fb = turf.polygon(b.coordinates as [number, number][][]);
    const result = turf.intersect(turf.featureCollection([fa, fb]));
    if (!result) return null;
    if (result.geometry.type === "Polygon") {
      return { type: "Polygon", coordinates: result.geometry.coordinates as [number, number][][] };
    }
    if (result.geometry.type === "MultiPolygon") {
      return {
        type: "MultiPolygon",
        coordinates: result.geometry.coordinates as [number, number][][][],
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function unionPolygons(
  a: GeoJSONPolygon,
  b: GeoJSONPolygon,
): GeoJSONPolygon | GeoJSONMultiPolygon | null {
  try {
    const fa = turf.polygon(a.coordinates as [number, number][][]);
    const fb = turf.polygon(b.coordinates as [number, number][][]);
    const result = turf.union(turf.featureCollection([fa, fb]));
    if (!result) return null;
    if (result.geometry.type === "Polygon") {
      return { type: "Polygon", coordinates: result.geometry.coordinates as [number, number][][] };
    }
    if (result.geometry.type === "MultiPolygon") {
      return {
        type: "MultiPolygon",
        coordinates: result.geometry.coordinates as [number, number][][][],
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Subtract `b` from `a`, returning whatever's left (Polygon, MultiPolygon, or null). */
export function subtractPolygons(
  a: GeoJSONPolygon,
  b: GeoJSONPolygon,
): GeoJSONPolygon | GeoJSONMultiPolygon | null {
  try {
    const fa = turf.polygon(a.coordinates as [number, number][][]);
    const fb = turf.polygon(b.coordinates as [number, number][][]);
    const result = turf.difference(turf.featureCollection([fa, fb]));
    if (!result) return null;
    if (result.geometry.type === "Polygon") {
      return { type: "Polygon", coordinates: result.geometry.coordinates as [number, number][][] };
    }
    if (result.geometry.type === "MultiPolygon") {
      return {
        type: "MultiPolygon",
        coordinates: result.geometry.coordinates as [number, number][][][],
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Compute area of any polygon or multipolygon in km². */
export function geometryAreaKm2(geom: GeoJSONPolygon | GeoJSONMultiPolygon | null): number {
  if (!geom) return 0;
  try {
    let feature: Feature<Polygon | MultiPolygon>;
    if (geom.type === "Polygon") {
      feature = turf.polygon(geom.coordinates as [number, number][][]) as Feature<Polygon>;
    } else {
      feature = turf.multiPolygon(
        geom.coordinates as [number, number][][][],
      ) as Feature<MultiPolygon>;
    }
    return turf.area(feature) / 1_000_000;
  } catch {
    return 0;
  }
}

// ---------- Viewport helpers ----------

export interface BoundingBox {
  north: number;
  south: number;
  east: number;
  west: number;
}

export function polygonBoundingBox(poly: GeoJSONPolygon): BoundingBox {
  const ring = poly.coordinates[0];
  let north = -Infinity, south = Infinity, east = -Infinity, west = Infinity;
  for (const [lng, lat] of ring) {
    if (lat > north) north = lat;
    if (lat < south) south = lat;
    if (lng > east) east = lng;
    if (lng < west) west = lng;
  }
  return { north, south, east, west };
}

export function bboxIntersect(a: BoundingBox, b: BoundingBox): boolean {
  return (
    a.west <= b.east &&
    a.east >= b.west &&
    a.south <= b.north &&
    a.north >= b.south
  );
}

export function polygonIntersectsBbox(poly: GeoJSONPolygon, bbox: BoundingBox): boolean {
  const polyBbox = polygonBoundingBox(poly);
  return bboxIntersect(polyBbox, bbox);
}

export function bboxToGeoJSONPolygon(bbox: BoundingBox): GeoJSONPolygon {
  return {
    type: "Polygon",
    coordinates: [[
      [bbox.west, bbox.south],
      [bbox.east, bbox.south],
      [bbox.east, bbox.north],
      [bbox.west, bbox.north],
      [bbox.west, bbox.south],
    ]],
  };
}

export type { Feature, FeatureCollection };
