// Ranova core domain types — mirror the Firestore document model.

export interface LatLng {
  lat: number;
  lng: number;
}

/** A single GPS sample recorded during a run. */
export interface GpsPoint {
  lat: number;
  lng: number;
  timestamp: number; // epoch ms
  accuracy: number;  // meters, from Geolocation API
}

export type GeoPoint = [number, number]; // [lng, lat] for GeoJSON

/** GeoJSON Polygon stored in Firestore (array of [lng,lat]). */
export interface GeoJSONPolygon {
  type: "Polygon";
  coordinates: GeoPoint[][]; // first ring = outer, rest = holes
}

export interface User {
  id: string;
  displayName: string;
  photoURL?: string | null;
  email: string | null;
  totalAreaKm2: number;
  currentStreak: number;
  longestStreak: number;
  lastRunDate: string | null; // ISO date (YYYY-MM-DD)
  createdAt: number;
}

export interface Territory {
  id: string;
  ownerId: string;
  ownerName: string;
  polygon: GeoJSONPolygon;
  areaKm2: number;
  capturedAt: number;
  lastDefendedAt: number;
  geohash: string; // approximate center geohash, for viewport queries
  center: LatLng;
}

export interface Run {
  id: string;
  userId: string;
  startedAt: number;
  endedAt: number;
  path: GpsPoint[];
  distanceKm: number;
  durationSec: number;
  avgSpeedKmh: number;
  closedLoop: boolean;
  resultingTerritoryId: string | null;
  flaggedSuspicious: boolean;
  flaggedReason?: string;
}

export type NotificationType =
  | "territory_captured"
  | "territory_lost"
  | "streak_reminder"
  | "streak_broken"
  | "weekly_recap"
  | "defense_reminder";

export interface AppNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  read: boolean;
  createdAt: number;
}

export interface LeaderboardEntry {
  userId: string;
  displayName: string;
  photoURL?: string | null;
  totalAreaKm2: number;
  currentStreak: number;
  territoriesOwned: number;
  rank: number;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  icon: string;
  earnedAt: number;
}

// ----- Capture rule config (tunable via env / constants) -----

export interface CaptureConfig {
  loopClosureRadiusM: number;     // default 25
  minLoopDistanceM: number;       // default 400
  minEnclosedAreaKm2: number;     // default 0.005 (~5,000 m²)
  pathSimplificationToleranceM: number; // default 5
  maxPlausibleSpeedKmh: number;   // default 25
  minGpsAccuracyM: number;        // reject points with accuracy > this (default 50)
  minPointsPerMinute: number;     // anti-teleport (default 8)
  captureCooldownSec: number;     // default 300 (5 min)
}

export const DEFAULT_CAPTURE_CONFIG: CaptureConfig = {
  loopClosureRadiusM: 25,
  minLoopDistanceM: 400,
  minEnclosedAreaKm2: 0.005,
  pathSimplificationToleranceM: 5,
  maxPlausibleSpeedKmh: 25,
  minGpsAccuracyM: 50,
  minPointsPerMinute: 8,
  captureCooldownSec: 300,
};

export interface CaptureResult {
  ok: boolean;
  reason?: string;
  flagged?: boolean;
  flaggedReason?: string;
  newTerritory?: Territory;
  capturedFromOthers?: Array<{ territoryId: string; ownerId: string; areaLostKm2: number }>;
  attackerGainKm2?: number;
}
