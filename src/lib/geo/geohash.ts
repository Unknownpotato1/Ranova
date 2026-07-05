import { geohashForLocation, geohashQueryBounds, distanceBetween } from "geofire-common";
import type { LatLng, BoundingBox } from "@/lib/types";
import type { GeoJSONPolygon } from "@/lib/types";
import { polygonCenter } from "./geometry";

/** Compute a geohash string for a LatLng. */
export function geohashForLatLng(lat: number, lng: number, precision = 8): string {
  return geohashForLocation([lat, lng]).slice(0, precision);
}

/** Compute geohash for the center of a polygon. */
export function geohashForPolygon(poly: GeoJSONPolygon, precision = 8): string {
  const c = polygonCenter(poly);
  return geohashForLatLng(c.lat, c.lng, precision);
}

/**
 * Returns an array of [start, end] geohash query bounds covering the viewport.
 * Use these to query Firestore: `where("geohash", ">=", start).where("geohash", "<=", end)`.
 */
export function geohashBoundsForViewport(
  bbox: BoundingBox,
  precision = 6,
): Array<[string, string]> {
  // geofire expects [lat, lng] pairs in the corner order: [southWest, northEast]
  const bounds = geohashQueryBounds(
    [
      [bbox.south, bbox.west],
      [bbox.north, bbox.east],
    ],
    precision,
  );
  return bounds;
}

/** Distance in meters between two LatLng points. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  return distanceBetween([a.lat, a.lng], [b.lat, b.lng]);
}

/** Returns true if the user is within `meters` of any point. */
export function isNear(
  userLoc: LatLng,
  points: LatLng[],
  meters: number,
): boolean {
  return points.some((p) => distanceMeters(userLoc, p) <= meters);
}
