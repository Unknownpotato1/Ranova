import type {
  User,
  Territory,
  Run,
  AppNotification,
  GeoJSONPolygon,
  GeoJSONMultiPolygon,
} from "@/lib/types";
import { polygonIntersectsBbox, type BoundingBox } from "@/lib/geo/geometry";

/**
 * Data Access Layer contract.
 *
 * The app talks to this interface only. There are two implementations:
 *   - ServerInMemoryDataLayer (default in this sandbox; persists in module
 *     memory on the Next.js server process. Survives across API requests as
 *     long as the dev server lives. Use FirestoreDataLayer in production.)
 *   - FirestoreDataLayer (drop-in when NEXT_PUBLIC_FIREBASE_* env vars are set;
 *     not included in this sandbox build, but the contract is identical.)
 *
 * Both implementations must satisfy this contract. The Cloud Function
 * equivalent code in /functions/src uses the same FirestoreDataLayer module.
 */

export interface DataLayer {
  // Users
  getUser(userId: string): Promise<User | null>;
  upsertUser(user: User): Promise<void>;
  updateUserStats(
    userId: string,
    patch: Partial<Pick<User, "totalAreaKm2" | "currentStreak" | "longestStreak" | "lastRunDate">>,
  ): Promise<void>;
  listUsers(limit?: number): Promise<User[]>;

  // Territories
  getTerritory(territoryId: string): Promise<Territory | null>;
  getTerritoriesInBbox(bbox: BoundingBox): Promise<Territory[]>;
  getTerritoriesByOwner(ownerId: string): Promise<Territory[]>;
  upsertTerritory(t: Territory): Promise<void>;
  updateTerritoryPolygon(
    territoryId: string,
    polygon: GeoJSONPolygon | GeoJSONMultiPolygon,
    areaKm2: number,
  ): Promise<void>;
  deleteTerritory(territoryId: string): Promise<void>;

  // Runs
  saveRun(run: Run): Promise<void>;
  getRunsByUser(userId: string, limit?: number): Promise<Run[]>;

  // Notifications
  getNotifications(userId: string): Promise<AppNotification[]>;
  saveNotification(n: AppNotification): Promise<void>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(userId: string): Promise<void>;

  // Misc
  resetAll(): Promise<void>;
}

// ---------- ServerInMemoryDataLayer ----------
//
// Module-level singletons. Survive across hot reloads in dev (Next.js
// preserves module state) and across API requests. For production, swap with
// FirestoreDataLayer.

interface InMemoryDB {
  users: Map<string, User>;
  territories: Map<string, Territory>;
  runs: Map<string, Run>;
  notifications: AppNotification[];
}

// Use globalThis to survive hot reloads in dev.
const g = globalThis as unknown as { __RANOVA_DB__?: InMemoryDB };
if (!g.__RANOVA_DB__) {
  g.__RANOVA_DB__ = {
    users: new Map(),
    territories: new Map(),
    runs: new Map(),
    notifications: [],
  };
}
const DB: InMemoryDB = g.__RANOVA_DB__!;

function bboxIntersectsTerritory(t: Territory, bbox: BoundingBox): boolean {
  if (t.polygon.type === "Polygon") {
    return polygonIntersectsBbox(t.polygon, bbox);
  }
  // MultiPolygon — check each ring
  const mp = t.polygon as unknown as GeoJSONMultiPolygon;
  for (const ring of mp.coordinates) {
    const singlePoly: GeoJSONPolygon = { type: "Polygon", coordinates: ring };
    if (polygonIntersectsBbox(singlePoly, bbox)) return true;
  }
  return false;
}

export class ServerInMemoryDataLayer implements DataLayer {
  async getUser(userId: string): Promise<User | null> {
    return DB.users.get(userId) ?? null;
  }
  async upsertUser(user: User): Promise<void> {
    DB.users.set(user.id, { ...user });
  }
  async updateUserStats(
    userId: string,
    patch: Partial<Pick<User, "totalAreaKm2" | "currentStreak" | "longestStreak" | "lastRunDate">>,
  ): Promise<void> {
    const u = DB.users.get(userId);
    if (!u) return;
    Object.assign(u, patch);
  }
  async listUsers(limit = 1000): Promise<User[]> {
    return Array.from(DB.users.values()).slice(0, limit);
  }

  async getTerritory(territoryId: string): Promise<Territory | null> {
    return DB.territories.get(territoryId) ?? null;
  }
  async getTerritoriesInBbox(bbox: BoundingBox): Promise<Territory[]> {
    const out: Territory[] = [];
    for (const t of DB.territories.values()) {
      if (bboxIntersectsTerritory(t, bbox)) out.push(t);
    }
    return out;
  }
  async getTerritoriesByOwner(ownerId: string): Promise<Territory[]> {
    const out: Territory[] = [];
    for (const t of DB.territories.values()) {
      if (t.ownerId === ownerId) out.push(t);
    }
    return out;
  }
  async upsertTerritory(t: Territory): Promise<void> {
    DB.territories.set(t.id, { ...t });
  }
  async updateTerritoryPolygon(
    territoryId: string,
    polygon: GeoJSONPolygon | GeoJSONMultiPolygon,
    areaKm2: number,
  ): Promise<void> {
    const t = DB.territories.get(territoryId);
    if (!t) return;
    t.polygon = polygon as GeoJSONPolygon; // stored loosely
    t.areaKm2 = areaKm2;
    t.lastDefendedAt = Date.now();
  }
  async deleteTerritory(territoryId: string): Promise<void> {
    DB.territories.delete(territoryId);
  }

  async saveRun(run: Run): Promise<void> {
    DB.runs.set(run.id, { ...run });
  }
  async getRunsByUser(userId: string, limit = 50): Promise<Run[]> {
    return Array.from(DB.runs.values())
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, limit);
  }

  async getNotifications(userId: string): Promise<AppNotification[]> {
    return DB.notifications
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  async saveNotification(n: AppNotification): Promise<void> {
    DB.notifications.push(n);
  }
  async markNotificationRead(id: string): Promise<void> {
    const n = DB.notifications.find((x) => x.id === id);
    if (n) n.read = true;
  }
  async markAllNotificationsRead(userId: string): Promise<void> {
    for (const n of DB.notifications) {
      if (n.userId === userId) n.read = true;
    }
  }

  async resetAll(): Promise<void> {
    DB.users.clear();
    DB.territories.clear();
    DB.runs.clear();
    DB.notifications.length = 0;
  }
}

// ---------- Singleton ----------

let _layer: DataLayer | null = null;

export function getDataLayer(): DataLayer {
  if (_layer) return _layer;
  _layer = new ServerInMemoryDataLayer();
  return _layer;
}

export function _setDataLayerForTesting(layer: DataLayer): void {
  _layer = layer;
}
