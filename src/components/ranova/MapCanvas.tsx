"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  GoogleMap,
  Polygon,
  Polyline,
  InfoWindow,
  Marker,
  useGoogleMap,
} from "@react-google-maps/api";
import type { LatLng, Territory, GeoJSONPolygon } from "@/lib/types";
import type { GeoJSONMultiPolygon } from "@/lib/geo/geometry";
import { ownerColor, ownerStroke } from "@/lib/colors";
import { useGoogleMaps, useMapsFallback } from "@/components/ranova/GoogleMapsProvider";
import { MapsErrorBoundary } from "@/components/ranova/MapsErrorBoundary";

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

const MAP_CONTAINER_STYLE: React.CSSProperties = {
  width: "100%",
  height: "100%",
};

const MAP_OPTIONS: google.maps.MapOptions = {
  disableDefaultUI: true,        // we render our own zoom/controls
  clickableIcons: false,         // don't intercept clicks on POIs
  gestureHandling: "greedy",     // one-finger pan without needing Ctrl
  maxZoom: 20,
  minZoom: 1,
  backgroundColor: "#e8eef3",
  styles: [
    { featureType: "poi", stylers: [{ visibility: "off" }] },
    { featureType: "transit", stylers: [{ visibility: "simplified" }] },
  ],
};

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
  const { status, isReady } = useGoogleMaps();
  const fallback = useMapsFallback();

  // The GoogleMap instance — we get it via the children callback so we can
  // call imperative methods like panTo / setZoom / fitBounds.
  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const [infoWindow, setInfoWindow] = useState<{ lat: number; lng: number; territory: Territory } | null>(null);
  const lastViewportEmitRef = useRef<number>(0);

  // Effective center: explicit prop, or user location, or default.
  const effectiveCenter = useMemo<LatLng>(() => {
    if (center) return center;
    if (userLocation) return { lat: userLocation.lat, lng: userLocation.lng };
    return DEFAULT_CENTER;
  }, [center, userLocation]);

  // Imperative API — calls the underlying Google Maps methods.
  useImperativeHandle(ref, () => ({
    panTo: (lat: number, lng: number) => {
      mapInstanceRef.current?.panTo({ lat, lng });
    },
    fitBounds: (bbox) => {
      const map = mapInstanceRef.current;
      if (!map) return;
      const bounds = new google.maps.LatLngBounds(
        { lat: bbox.south, lng: bbox.west },
        { lat: bbox.north, lng: bbox.east },
      );
      map.fitBounds(bounds, 40 /* padding px */);
    },
    getZoom: () => mapInstanceRef.current?.getZoom() ?? zoom,
    setZoom: (z: number) => {
      mapInstanceRef.current?.setZoom(z);
    },
  }), [zoom]);

  // ----- Viewport change debounce -----
  // Emit at most once per 500ms when the map idle event fires.
  const handleIdle = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map || !onViewportChanged) return;
    const now = Date.now();
    if (now - lastViewportEmitRef.current < 500) return;
    lastViewportEmitRef.current = now;
    const b = map.getBounds();
    if (!b) return;
    onViewportChanged({
      north: b.getNorthEast().lat(),
      south: b.getSouthWest().lat(),
      east: b.getNorthEast().lng(),
      west: b.getSouthWest().lng(),
    });
  }, [onViewportChanged]);

  // ----- Map click handler (only fires if no polygon was clicked) -----
  const handleMapClick = useCallback(
    (e: google.maps.MapMouseEvent) => {
      // Close any open InfoWindow
      setInfoWindow(null);
      if (onMapClick && e.latLng) {
        onMapClick({ lat: e.latLng.lat(), lng: e.latLng.lng() });
      }
    },
    [onMapClick, setInfoWindow],
  );

  // Show fallback UI when the map isn't ready OR when a runtime error
  // (invalid key, etc.) was detected after script load.
  if (!isReady || status === "runtime-error" || status === "error") {
    return (
      <div className={className} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
        {fallback}
      </div>
    );
  }

  // ----- Build polygon paths for each territory -----
  // Google Maps Polygon expects `paths` as `LatLngLiteral[][]` (one path per
  // ring; first ring = outer, rest = holes). For MultiPolygon territories
  // we render each polygon as a separate <Polygon> (Google Maps has no
  // native MultiPolygon — multiple <Polygon>s with the same options is the
  // standard pattern).
  const territoryPolys = territories.flatMap((t) => {
    const rings: LatLng[][] = t.polygon.type === "Polygon"
      ? [t.polygon.coordinates as unknown as LatLng[]]
      : (t.polygon as unknown as GeoJSONMultiPolygon).coordinates.map(
          (ring: LatLng[][]) => ring[0] as LatLng[],
        );
    return rings.map((path, idx) => ({
      key: `${t.id}-${idx}`,
      territory: t,
      path: path.map((p) => ({ lat: p[1], lng: p[0] })) as { lat: number; lng: number }[],
    }));
  });

  // Live run path as Polyline (Google Maps expects {lat, lng}[])
  const runPolylinePath = activeRunPath.map((p) => ({ lat: p.lat, lng: p.lng }));

  // If the loop is closed, also build a preview polygon so the user sees
  // what they're about to capture.
  const previewPolygonPath = loopClosed && activeRunPath.length >= 3
    ? [...runPolylinePath, runPolylinePath[0]]
    : null;

  return (
    <div
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}
    >
      <MapsErrorBoundary
        fallback={
          <div className="flex flex-col items-center justify-center h-full w-full bg-slate-50 p-6 text-center">
            <div className="max-w-sm space-y-3">
              <div className="mx-auto h-10 w-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center text-xl">!</div>
              <p className="text-sm font-semibold text-red-700">Map failed to load</p>
              <p className="text-xs text-slate-600">
                Google Maps couldn&apos;t initialize. This is usually an invalid or
                restricted API key. Check the browser console for details, then verify
                your <code className="bg-slate-200 px-1 py-0.5 rounded text-[11px]">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code>.
              </p>
            </div>
          </div>
        }
      >
      <GoogleMap
        mapContainerStyle={MAP_CONTAINER_STYLE}
        center={effectiveCenter}
        zoom={zoom}
        options={MAP_OPTIONS}
        onClick={handleMapClick}
        onLoad={(map) => {
          mapInstanceRef.current = map;
          // Emit the initial viewport once loaded
          handleIdle();
        }}
        onIdle={handleIdle}
        onUnmount={() => {
          mapInstanceRef.current = null;
        }}
      >
        {/* Territories as Polygons */}
        {territoryPolys.map(({ key, territory, path }) => {
          const isSelected = selectedTerritoryId === territory.id;
          const fillColor = ownerColor(territory.ownerId, 0.4);
          const strokeColor = ownerStroke(territory.ownerId);
          return (
            <Polygon
              key={key}
              paths={[path]}
              options={{
                fillColor,
                fillOpacity: 0.4,
                strokeColor,
                strokeOpacity: 1,
                strokeWeight: isSelected ? 3 : 1.5,
                clickable: true,
                zIndex: isSelected ? 2 : 1,
              }}
              onClick={(e) => {
                if (e.latLng) {
                  setInfoWindow({
                    lat: e.latLng.lat(),
                    lng: e.latLng.lng(),
                    territory,
                  });
                }
                onTerritoryClick?.(territory);
              }}
            />
          );
        })}

        {/* Live run path Polyline */}
        {runPolylinePath.length > 0 && !previewPolygonPath && (
          <Polyline
            path={runPolylinePath}
            options={{
              strokeColor: "#dc2626",
              strokeOpacity: 1,
              strokeWeight: 5,
              clickable: false,
              zIndex: 10,
            }}
          />
        )}

        {/* Closed-loop preview Polygon (green) */}
        {previewPolygonPath && (
          <Polygon
            paths={[previewPolygonPath]}
            options={{
              fillColor: "#16a34a",
              fillOpacity: 0.35,
              strokeColor: "#16a34a",
              strokeOpacity: 1,
              strokeWeight: 4,
              clickable: false,
              zIndex: 11,
            }}
          />
        )}

        {/* Start-of-run marker */}
        {activeRunPath.length > 0 && (
          <Marker
            position={runPolylinePath[0]}
            icon={{
              path: google.maps.SymbolPath.CIRCLE,
              scale: 7,
              fillColor: loopClosed ? "#16a34a" : "#dc2626",
              fillOpacity: 1,
              strokeColor: "#ffffff",
              strokeWeight: 2,
            }}
            zIndex={12}
          />
        )}

        {/* Current position marker (live) */}
        {activeRunPath.length > 1 && !loopClosed && (
          <Marker
            position={runPolylinePath[runPolylinePath.length - 1]}
            icon={{
              path: google.maps.SymbolPath.CIRCLE,
              scale: 6,
              fillColor: "#ffffff",
              fillOpacity: 1,
              strokeColor: "#dc2626",
              strokeWeight: 3,
            }}
            zIndex={13}
          />
        )}

        {/* User location marker */}
        {userLocation && (
          <UserLocationMarker
            lat={userLocation.lat}
            lng={userLocation.lng}
            accuracyM={userLocation.accuracy}
          />
        )}

        {/* InfoWindow for selected/clicked territory */}
        {infoWindow && (
          <InfoWindow
            position={{ lat: infoWindow.lat, lng: infoWindow.lng }}
            onCloseClick={() => setInfoWindow(null)}
            options={{ maxWidth: 240 }}
          >
            <div style={{ padding: "4px 2px", fontFamily: "system-ui, sans-serif" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <div
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: 4,
                    backgroundColor: ownerColor(infoWindow.territory.ownerId, 0.85),
                    border: `1px solid ${ownerStroke(infoWindow.territory.ownerId)}`,
                  }}
                />
                <strong style={{ fontSize: 14 }}>{infoWindow.territory.ownerName}&apos;s kingdom</strong>
              </div>
              <div style={{ fontSize: 12, color: "#475569" }}>
                <div>
                  <strong>Area:</strong> {formatArea(infoWindow.territory.areaKm2)}
                </div>
                <div>
                  <strong>Captured:</strong> {new Date(infoWindow.territory.capturedAt).toLocaleDateString()}
                </div>
                <div>
                  <strong>Last defended:</strong> {new Date(infoWindow.territory.lastDefendedAt).toLocaleDateString()}
                </div>
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
      </MapsErrorBoundary>

      {/* Overlay controls (zoom + recenter handled by parent via ref) */}
      {showUserControls && <ZoomControls mapRef={mapInstanceRef} />}
    </div>
  );
});

// ---------- Sub-components ----------

function ZoomControls({ mapRef }: { mapRef: React.MutableRefObject<google.maps.Map | null> }) {
  return (
    <div className="absolute right-3 top-3 flex flex-col gap-1 pointer-events-none">
      <button
        type="button"
        onClick={() => mapRef.current?.setZoom((mapRef.current?.getZoom() ?? 16) + 1)}
        className="pointer-events-auto h-9 w-9 rounded-md border border-slate-300 bg-white text-lg font-bold shadow-sm hover:bg-slate-50"
        aria-label="Zoom in"
      >+</button>
      <button
        type="button"
        onClick={() => mapRef.current?.setZoom((mapRef.current?.getZoom() ?? 16) - 1)}
        className="pointer-events-auto h-9 w-9 rounded-md border border-slate-300 bg-white text-lg font-bold shadow-sm hover:bg-slate-50"
        aria-label="Zoom out"
      >−</button>
    </div>
  );
}

/** User location marker with accuracy circle overlay. */
function UserLocationMarker({ lat, lng, accuracyM }: { lat: number; lng: number; accuracyM: number }) {
  const map = useGoogleMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  // Create / update the accuracy circle imperatively.
  useEffect(() => {
    if (!map || typeof google === "undefined") return;
    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        center: { lat, lng },
        radius: Math.max(8, accuracyM),
        fillColor: "#3b82f6",
        fillOpacity: 0.18,
        strokeColor: "#3b82f6",
        strokeOpacity: 0.35,
        strokeWeight: 1,
        clickable: false,
        zIndex: 0,
      });
    } else {
      circleRef.current.setCenter({ lat, lng });
      circleRef.current.setRadius(Math.max(8, accuracyM));
    }
    return () => {
      circleRef.current?.setMap(null);
      circleRef.current = null;
    };
  }, [map, lat, lng, accuracyM]);

  return (
    <Marker
      position={{ lat, lng }}
      icon={{
        path: google.maps.SymbolPath.CIRCLE,
        scale: 9,
        fillColor: "#3b82f6",
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 3,
      }}
      zIndex={5}
    />
  );
}

// ---------- Helpers ----------

function formatArea(km2: number): string {
  if (km2 < 0.01) return `${(km2 * 1_000_000).toFixed(0)} m²`;
  return `${km2.toFixed(4)} km²`;
}

// Suppress unused import warning
void useGoogleMap;
