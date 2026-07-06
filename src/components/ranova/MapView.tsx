"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { MapCanvas } from "@/components/ranova/MapCanvas";
import { RunTracker } from "@/components/ranova/RunTracker";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Crosshair, Crown, Layers, AlertTriangle } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { ownerColor, ownerStroke } from "@/lib/colors";
import type { Territory, LatLng, GpsPoint } from "@/lib/types";
import type { MapCanvasHandle } from "@/components/ranova/MapCanvas";

interface MapViewProps {
  onRunComplete: (path: GpsPoint[]) => void;
}

interface BBox {
  north: number;
  south: number;
  east: number;
  west: number;
}

export function MapView({ onRunComplete }: MapViewProps) {
  const userLocation = useAppStore((s) => s.userLocation);
  const isTracking = useAppStore((s) => s.isTracking);
  const activeRunPath = useAppStore((s) => s.activeRunPath);
  const currentUser = useAppStore((s) => s.currentUser);
  const units = useAppStore((s) => s.units);
  const showToast = useAppStore((s) => s.showToast);
  const setVisibleTerritories = useAppStore((s) => s.setVisibleTerritories);
  const selectedTerritoryId = useAppStore((s) => s.selectedTerritoryId);
  const setSelectedTerritoryId = useAppStore((s) => s.setSelectedTerritoryId);

  const mapRef = useRef<MapCanvasHandle | null>(null);
  const [territories, setTerritories] = useState<Territory[]>([]);
  const seededRef = useRef(false);
  const [showLegend, setShowLegend] = useState(true);
  const lastLoadViewportRef = useRef<string>("");

  // Initial map center: user location or default (SF). The map reads this
  // once on mount — subsequent pans happen via the imperative ref.
  const [initialCenter] = useState<LatLng>({ lat: 37.7749, lng: -122.4194 });
  // Default zoom 14 (about 4km × 4km viewport) — wide enough that seeded
  // demo territories (placed ~1.3-1.7km from center) are visible without
  // requiring a GPS fix first.
  const INITIAL_ZOOM = 14;

  // ---------- Viewport-based territory loading ----------
  // Triggered by MapCanvas's onViewportChanged (debounced 500ms inside the
  // component). We also dedupe identical bboxes so we don't re-fetch on
  // tiny movements that round to the same bounds.
  const loadTerritoriesInBbox = useCallback(async (bbox: BBox) => {
    const key = `${bbox.north.toFixed(5)},${bbox.south.toFixed(5)},${bbox.east.toFixed(5)},${bbox.west.toFixed(5)}`;
    if (key === lastLoadViewportRef.current) return;
    lastLoadViewportRef.current = key;
    try {
      const res = await fetch(
        `/api/territories?north=${bbox.north}&south=${bbox.south}&east=${bbox.east}&west=${bbox.west}`,
      );
      const data = await res.json();
      if (data?.ok) {
        const list: Territory[] = data.territories ?? [];
        setTerritories(list);
        setVisibleTerritories(list);
      }
    } catch {
      // network error — keep showing existing territories
    }
  }, [setVisibleTerritories]);

  const handleViewportChanged = useCallback((bbox: BBox) => {
    loadTerritoriesInBbox(bbox);
  }, [loadTerritoriesInBbox]);

  // ---------- Demo seeding on first GPS fix OR on mount (whichever first) ----------
  // Seeds 5 demo AI players near the map center so the map isn't empty.
  // Also runs on mount with the default SF center — that way users without
  // GPS permission still see seeded territories (they can re-center on
  // themselves later via the Recenter button).
  useEffect(() => {
    const seedLat = userLocation?.lat ?? initialCenter.lat;
    const seedLng = userLocation?.lng ?? initialCenter.lng;
    if (seededRef.current) return;
    let cancelled = false;
    (async () => {
      seededRef.current = true;
      try {
        await fetch(`/api/seed?lat=${seedLat}&lng=${seedLng}`, { method: "POST" });
        if (cancelled) return;
        // Kick the map into re-emitting its viewport so the freshly-seeded
        // territories load. A tiny pan is enough to trigger moveend.
        if (mapRef.current) {
          mapRef.current.panTo(seedLat, seedLng);
        }
      } catch {
        seededRef.current = false;
      }
    })();
    return () => { cancelled = true; };
  }, [userLocation?.lat, userLocation?.lng, initialCenter.lat, initialCenter.lng]);

  // Pan to user location once on first GPS fix (when not actively running).
  useEffect(() => {
    if (userLocation && !isTracking && mapRef.current) {
      mapRef.current.panTo(userLocation.lat, userLocation.lng);
      mapRef.current.setZoom(17);
    }
  }, [userLocation?.lat, userLocation?.lng, isTracking]);

  // Compute selected territory from list (derived state, not stored).
  const selected = selectedTerritoryId
    ? territories.find((t) => t.id === selectedTerritoryId) ?? null
    : null;

  const handleTerritoryClick = (t: Territory) => {
    setSelectedTerritoryId(t.id);
  };

  const handleMapClick = () => {
    setSelectedTerritoryId(null);
  };

  const handleRecenter = () => {
    if (userLocation && mapRef.current) {
      mapRef.current.panTo(userLocation.lat, userLocation.lng);
      mapRef.current.setZoom(17);
    }
  };

  const handleFitMyTerritories = () => {
    if (!currentUser) return;
    const mine = territories.filter((t) => t.ownerId === currentUser.id);
    if (mine.length === 0) {
      showToast("You have no territory yet. Run to capture some!", "default");
      return;
    }
    let north = -Infinity, south = Infinity, east = -Infinity, west = Infinity;
    for (const t of mine) {
      const polys = t.polygon.type === "Polygon"
        ? [t.polygon.coordinates as [number, number][][]]
        : (t.polygon as unknown as { coordinates: [number, number][][][] }).coordinates;
      for (const ring of polys) {
        for (const [lng, lat] of ring[0]) {
          if (lat > north) north = lat;
          if (lat < south) south = lat;
          if (lng > east) east = lng;
          if (lng < west) west = lng;
        }
      }
    }
    mapRef.current?.fitBounds({ north, south, east, west });
  };

  const fmtArea = (km2: number) => {
    if (units === "mi") return `${(km2 / 2.58999).toFixed(3)} mi²`;
    if (km2 < 0.01) return `${(km2 * 1_000_000).toFixed(0)} m²`;
    return `${km2.toFixed(4)} km²`;
  };

  return (
    <div className="flex flex-col h-full">
      {/* Map */}
      <div className="relative flex-1 min-h-0">
        <MapCanvas
          ref={mapRef}
          center={initialCenter}
          zoom={INITIAL_ZOOM}
          userLocation={userLocation}
          territories={territories}
          activeRunPath={activeRunPath.map((p) => ({ lat: p.lat, lng: p.lng }))}
          loopClosed={false}
          selectedTerritoryId={selectedTerritoryId}
          onTerritoryClick={handleTerritoryClick}
          onMapClick={handleMapClick}
          onViewportChanged={handleViewportChanged}
          className="absolute inset-0"
        />

        {/* Top-right controls */}
        <div className="absolute right-3 top-3 flex flex-col gap-2">
          <Button size="sm" variant="secondary" className="h-9 w-9 p-0 shadow-md" onClick={handleRecenter} aria-label="Recenter">
            <Crosshair className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="secondary" className="h-9 w-9 p-0 shadow-md" onClick={handleFitMyTerritories} aria-label="Fit my territories">
            <Crown className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="secondary" className="h-9 w-9 p-0 shadow-md" onClick={() => setShowLegend((s) => !s)} aria-label="Toggle legend">
            <Layers className="h-4 w-4" />
          </Button>
        </div>

        {/* Legend */}
        {showLegend && territories.length > 0 && (
          <Card className="absolute left-3 top-3 p-2 max-w-[180px] shadow-md">
            <div className="text-xs font-semibold text-muted-foreground mb-1">Nearby kingdoms</div>
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {territories.slice(0, 8).map((t) => (
                <div key={t.id} className="flex items-center gap-1.5 text-xs">
                  <div className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: ownerColor(t.ownerId, 0.85), border: `1px solid ${ownerStroke(t.ownerId)}` }} />
                  <span className="truncate flex-1">{t.ownerName}</span>
                </div>
              ))}
              {territories.length > 8 && (
                <div className="text-xs text-muted-foreground">+{territories.length - 8} more</div>
              )}
            </div>
          </Card>
        )}

        {/* Selected territory info card (the InfoWindow on the map shows
            the same info; this card provides a persistent detail view). */}
        {selected && (
          <Card className="absolute left-3 right-3 bottom-3 p-3 shadow-lg">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-md flex items-center justify-center text-white font-bold" style={{ backgroundColor: ownerColor(selected.ownerId, 0.85) }}>
                {selected.ownerName.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm truncate">{selected.ownerName}&apos;s kingdom</div>
                <div className="text-xs text-muted-foreground">
                  {fmtArea(selected.areaKm2)} · captured {new Date(selected.capturedAt).toLocaleDateString()}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  Last defended: {new Date(selected.lastDefendedAt).toLocaleDateString()}
                </div>
              </div>
              {selected.ownerId === currentUser?.id && (
                <Badge variant="outline" className="bg-emerald-50 border-emerald-300 text-emerald-700 text-[10px]">
                  yours
                </Badge>
              )}
            </div>
          </Card>
        )}

        {/* PWA foreground warning */}
        {isTracking && (
          <div className="absolute left-3 right-3 top-3 bg-amber-50 border border-amber-300 rounded-md p-2 text-xs text-amber-800 flex items-start gap-2 shadow-md">
            <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
            <div>
              <strong>Keep app in foreground.</strong> iOS pauses GPS in background. Don&apos;t lock your screen during a run.
            </div>
          </div>
        )}
      </div>

      {/* Bottom panel: RunTracker */}
      <div className="flex-shrink-0 bg-white border-t border-slate-200 p-3 max-h-[45vh] overflow-y-auto">
        <RunTracker onComplete={onRunComplete} />
      </div>
    </div>
  );
}
