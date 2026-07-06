"use client";

import { useEffect, useState, forwardRef, type ComponentType } from "react";
import type { LatLng, Territory } from "@/lib/types";
import type { MapCanvasHandle } from "@/components/ranova/MapCanvasClient";

interface MapCanvasProps {
  className?: string;
  center?: LatLng;
  zoom?: number;
  userLocation?: { lat: number; lng: number; accuracy: number } | null;
  territories?: Territory[];
  activeRunPath?: LatLng[];
  loopClosed?: boolean;
  selectedTerritoryId?: string | null;
  onTerritoryClick?: (t: Territory) => void;
  onMapClick?: (latlng: LatLng) => void;
  showUserControls?: boolean;
  onViewportChanged?: (bbox: { north: number; south: number; east: number; west: number }) => void;
}

/**
 * SSR-safe wrapper around MapCanvasClient.
 *
 * Leaflet and react-leaflet both access `window` at module-eval time, which
 * breaks Next.js server-side rendering. This wrapper waits for the client
 * mount before dynamically importing the actual map component, so the
 * Leaflet module never loads on the server.
 */
export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  props,
  ref,
) {
  const [ClientMap, setClientMap] = useState<ComponentType<MapCanvasProps> | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    // Dynamic import happens only in the browser — Leaflet never loads on
    // the server.
    import("@/components/ranova/MapCanvasClient").then((m) => {
      setClientMap(() => m.MapCanvas);
    });
  }, []);

  if (!mounted || !ClientMap) {
    return (
      <div
        className={props.className}
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          overflow: "hidden",
          background: "#e8eef3",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div className="text-sm text-slate-500">Loading map…</div>
      </div>
    );
  }

  // forwardRef: pass the ref through to the client component.
  const ClientMapAny = ClientMap as any;
  return <ClientMapAny ref={ref} {...props} />;
});
