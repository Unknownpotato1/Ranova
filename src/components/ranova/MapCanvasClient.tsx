"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import {
  MapContainer,
  TileLayer,
  Polygon,
  Polyline,
  CircleMarker,
  Marker,
  Popup,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLng, Territory } from "@/lib/types";
import type { GeoJSONMultiPolygon } from "@/lib/geo/geometry";
import { ownerColor, ownerStroke } from "@/lib/colors";

// ---------- Types (preserve the old MapCanvas contract) ----------

export interface MapCanvasHandle {
  panTo: (lat: number, lng: number) => void;
  fitBounds: (bbox: { north: number; south: number; east: number; west: number }) => void;
  getZoom: () => number;
  setZoom: (z: number) => void;
}

interface MapCanvasProps {
  className?: string;
  center?: LatLng;
  zoom?: number;
  userLocation?: { lat: number; lng: number; accuracy: number } | null;
  territories?: Territory[];
  activeRunPath?: LatLng[];
  /** When true, the live run path is rendered as a closed polygon preview. */
  loopClosed?: boolean;
  selectedTerritoryId?: string | null;
  onTerritoryClick?: (t: Territory) => void;
  onMapClick?: (latlng: LatLng) => void;
  showUserControls?: boolean;
  /**
   * Fired when the map's viewport changes (debounced internally).
   * Use this to trigger viewport-based territory loading.
   */
  onViewportChanged?: (bbox: { north: number; south: number; east: number; west: number }) => void;
}

// ---------- Constants ----------

const DEFAULT_CENTER: LatLng = { lat: 37.7749, lng: -122.4194 }; // SF
const DEFAULT_ZOOM = 16;

// ---------- Helper: extract polygon rings from territory ----------
// Returns an array of rings, where each ring is an array of [lng, lat]
// (GeoJSON convention). For a Polygon, we return the outer ring only
// (ignoring holes for rendering simplicity — Ranova territories don't
// have holes anyway). For a MultiPolygon, we return the outer ring of
// each constituent polygon.

function territoryRings(t: Territory): [number, number][][] {
  if (t.polygon.type === "Polygon") {
    // GeoJSON Polygon: coordinates = [outerRing, hole1, hole2, ...]
    // outerRing = [[lng,lat], [lng,lat], ...]
    const outer = t.polygon.coordinates[0] as unknown as [number, number][];
    return [outer];
  }
  // MultiPolygon: coordinates = [poly1, poly2, ...] where each poly = [outer, hole1, ...]
  const mp = t.polygon as unknown as GeoJSONMultiPolygon;
  return mp.coordinates.map((poly) => poly[0] as [number, number][]);
}

// Convert [lng, lat] ring → [lat, lng] for Leaflet
function ringToLeaflet(ring: [number, number][]): [number, number][] {
  return ring.map((p) => [p[1], p[0]] as [number, number]);
}

// ---------- Component ----------

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  {
    className,
    center,
    zoom = DEFAULT_ZOOM,
    userLocation,
    territories = [],
    activeRunPath = [],
    loopClosed = false,
    selectedTerritoryId = null,
    onTerritoryClick,
    onMapClick,
    showUserControls = true,
    onViewportChanged,
  },
  ref,
) {
  const mapRef = useRef<L.Map | null>(null);
  const lastViewportEmitRef = useRef<number>(0);

  // Effective center: explicit prop, or user location, or default.
  const effectiveCenter = useMemo<[number, number]>(() => {
    if (center) return [center.lat, center.lng];
    if (userLocation) return [userLocation.lat, userLocation.lng];
    return [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng];
  }, [center, userLocation]);

  // Imperative API — calls the underlying Leaflet methods.
  useImperativeHandle(ref, () => ({
    panTo: (lat: number, lng: number) => {
      mapRef.current?.panTo([lat, lng]);
    },
    fitBounds: (bbox) => {
      const bounds = L.latLngBounds(
        [bbox.south, bbox.west],
        [bbox.north, bbox.east],
      );
      mapRef.current?.fitBounds(bounds, { padding: [40, 40] });
    },
    getZoom: () => mapRef.current?.getZoom() ?? zoom,
    setZoom: (z: number) => {
      mapRef.current?.setZoom(z);
    },
  }), [zoom]);

  // ----- Build polygon paths for each territory -----
  const territoryPolys = territories.flatMap((t) => {
    const rings = territoryRings(t);
    return rings.map((ring, idx) => ({
      key: `${t.id}-${idx}`,
      territory: t,
      positions: ringToLeaflet(ring),
    }));
  });

  // Live run path
  const runPath: [number, number][] = activeRunPath.map((p) => [p.lat, p.lng]);
  const previewPolygon = loopClosed && runPath.length >= 3
    ? [...runPath, runPath[0]]
    : null;

  return (
    <div
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}
    >
      <MapContainer
        center={effectiveCenter}
        zoom={zoom}
        style={{ width: "100%", height: "100%", background: "#e8eef3", zIndex: 0 }}
        zoomControl={false}
        attributionControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={20}
        />

        {/* Bind map events + ref via child components (react-leaflet pattern) */}
        <MapEventBinder
          onMapReady={(map) => { mapRef.current = map; }}
          onMapClick={onMapClick}
          onViewportChanged={onViewportChanged}
          lastEmitRef={lastViewportEmitRef}
        />

        {/* Territories as Polygons */}
        {territoryPolys.map(({ key, territory, positions }) => {
          const isSelected = selectedTerritoryId === territory.id;
          const fillColor = ownerColor(territory.ownerId, 0.4);
          const strokeColor = ownerStroke(territory.ownerId);
          return (
            <Polygon
              key={key}
              positions={positions}
              pathOptions={{
                color: strokeColor,
                fillColor: fillColor,
                fillOpacity: 0.4,
                weight: isSelected ? 3 : 1.5,
              }}
              eventHandlers={{
                click: (e) => {
                  e.originalEvent.stopPropagation();
                  onTerritoryClick?.(territory);
                },
              }}
            >
              <Popup>
                <div style={{ minWidth: 180, fontFamily: "system-ui, sans-serif" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                    <span
                      style={{
                        display: "inline-block",
                        width: 12, height: 12, borderRadius: 3,
                        backgroundColor: ownerColor(territory.ownerId, 0.85),
                        border: `1px solid ${ownerStroke(territory.ownerId)}`,
                      }}
                    />
                    <strong style={{ fontSize: 13 }}>{territory.ownerName}&apos;s kingdom</strong>
                  </div>
                  <div style={{ fontSize: 11, color: "#475569" }}>
                    <div><strong>Area:</strong> {formatArea(territory.areaKm2)}</div>
                    <div><strong>Captured:</strong> {new Date(territory.capturedAt).toLocaleDateString()}</div>
                    <div><strong>Last defended:</strong> {new Date(territory.lastDefendedAt).toLocaleDateString()}</div>
                  </div>
                </div>
              </Popup>
            </Polygon>
          );
        })}

        {/* Live run path as Polyline */}
        {runPath.length > 0 && !previewPolygon && (
          <Polyline
            positions={runPath}
            pathOptions={{ color: "#dc2626", weight: 5, opacity: 1 }}
          />
        )}

        {/* Closed-loop preview as green Polygon */}
        {previewPolygon && (
          <Polygon
            positions={previewPolygon}
            pathOptions={{
              color: "#16a34a",
              fillColor: "#16a34a",
              fillOpacity: 0.35,
              weight: 4,
            }}
          />
        )}

        {/* Start-of-run marker (circle) */}
        {runPath.length > 0 && (
          <CircleMarker
            center={runPath[0]}
            radius={7}
            pathOptions={{
              color: "#ffffff",
              fillColor: loopClosed ? "#16a34a" : "#dc2626",
              fillOpacity: 1,
              weight: 2,
            }}
          />
        )}

        {/* Current position marker (live) */}
        {runPath.length > 1 && !loopClosed && (
          <CircleMarker
            center={runPath[runPath.length - 1]}
            radius={6}
            pathOptions={{
              color: loopClosed ? "#16a34a" : "#dc2626",
              fillColor: "#ffffff",
              fillOpacity: 1,
              weight: 3,
            }}
          />
        )}

        {/* User location marker with accuracy circle */}
        {userLocation && <UserLocationMarker lat={userLocation.lat} lng={userLocation.lng} accuracyM={userLocation.accuracy} />}
      </MapContainer>

      {/* Overlay controls */}
      {showUserControls && <ZoomControls mapRef={mapRef} />}
    </div>
  );
});

// ---------- Sub-components ----------

/**
 * Binds map events and exposes the map instance via onMapReady.
 * Has to be a child of <MapContainer> per react-leaflet's API.
 */
function MapEventBinder({
  onMapReady,
  onMapClick,
  onViewportChanged,
  lastEmitRef,
}: {
  onMapReady: (map: L.Map) => void;
  onMapClick?: (latlng: LatLng) => void;
  onViewportChanged?: (bbox: { north: number; south: number; east: number; west: number }) => void;
  lastEmitRef: React.MutableRefObject<number>;
}) {
  const map = useMap();

  // Capture the map instance on mount
  useEffect(() => {
    onMapReady(map);
    // Emit initial viewport once
    if (onViewportChanged) {
      const b = map.getBounds();
      onViewportChanged({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
    }
    return () => {
      onMapReady(null as unknown as L.Map);
    };
  }, [map]);

  // Click + moveend handlers
  useMapEvents({
    click: (e) => {
      if (onMapClick) {
        onMapClick({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    },
    moveend: () => {
      if (!onViewportChanged) return;
      const now = Date.now();
      if (now - lastEmitRef.current < 500) return; // debounce 500ms
      lastEmitRef.current = now;
      const b = map.getBounds();
      onViewportChanged({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
    },
    zoomend: () => {
      if (!onViewportChanged) return;
      const now = Date.now();
      if (now - lastEmitRef.current < 500) return;
      lastEmitRef.current = now;
      const b = map.getBounds();
      onViewportChanged({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
    },
  });

  return null;
}

function ZoomControls({ mapRef }: { mapRef: React.MutableRefObject<L.Map | null> }) {
  return (
    <div className="absolute right-3 top-3 flex flex-col gap-1 z-[1000]">
      <button
        type="button"
        onClick={() => mapRef.current?.setZoom((mapRef.current?.getZoom() ?? 16) + 1)}
        className="h-9 w-9 rounded-md border border-slate-300 bg-white text-lg font-bold shadow-sm hover:bg-slate-50"
        aria-label="Zoom in"
      >+</button>
      <button
        type="button"
        onClick={() => mapRef.current?.setZoom((mapRef.current?.getZoom() ?? 16) - 1)}
        className="h-9 w-9 rounded-md border border-slate-300 bg-white text-lg font-bold shadow-sm hover:bg-slate-50"
        aria-label="Zoom out"
      >−</button>
    </div>
  );
}

/** User location with accuracy circle (Leaflet Circle for the radius). */
function UserLocationMarker({ lat, lng, accuracyM }: { lat: number; lng: number; accuracyM: number }) {
  const map = useMap();
  const accuracyRef = useRef<L.Circle | null>(null);

  useEffect(() => {
    if (!map) return;
    if (!accuracyRef.current) {
      accuracyRef.current = L.circle([lat, lng], {
        radius: Math.max(8, accuracyM),
        color: "#3b82f6",
        fillColor: "#3b82f6",
        fillOpacity: 0.18,
        weight: 1,
        opacity: 0.35,
      }).addTo(map);
    } else {
      accuracyRef.current.setLatLng([lat, lng]);
      accuracyRef.current.setRadius(Math.max(8, accuracyM));
    }
    return () => {
      if (accuracyRef.current) {
        map.removeLayer(accuracyRef.current);
        accuracyRef.current = null;
      }
    };
  }, [map, lat, lng, accuracyM]);

  return (
    <CircleMarker
      center={[lat, lng]}
      radius={9}
      pathOptions={{
        color: "#ffffff",
        fillColor: "#3b82f6",
        fillOpacity: 1,
        weight: 3,
      }}
    />
  );
}

// ---------- Helpers ----------

function formatArea(km2: number): string {
  if (km2 < 0.01) return `${(km2 * 1_000_000).toFixed(0)} m²`;
  return `${km2.toFixed(4)} km²`;
}

// Suppress unused import warning
void Marker;
