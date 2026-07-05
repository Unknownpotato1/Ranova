"use client";

import { useEffect, useRef, useImperativeHandle, forwardRef, useState, useCallback } from "react";
import type { LatLng, Territory, GeoJSONPolygon } from "@/lib/types";
import type { GeoJSONMultiPolygon } from "@/lib/geo/geometry";
import { polygonCenter, polygonBoundingBox, type BoundingBox } from "@/lib/geo/geometry";

// ---------- Mercator projection helpers ----------
// We use Web Mercator (EPSG:3857) projection. lat/lng → x/y in meters, then
// scaled to pixels at the current zoom level.

const R = 6378137; // Earth radius in meters
const HALF_PI = Math.PI / 2;

function lngToX(lng: number): number {
  return R * (lng * Math.PI / 180);
}
function latToY(lat: number): number {
  const s = Math.sin(lat * Math.PI / 180);
  return R * Math.log((1 + s) / (1 - s)) / 2;
}

function xToLng(x: number): number {
  return (x / R) * 180 / Math.PI;
}
function yToLat(y: number): number {
  return (2 * Math.atan(Math.exp(y / R)) - HALF_PI) * 180 / Math.PI;
}

// ---------- Color helpers ----------

function hashString(s: string): number {
  // Defensive: handle undefined/null/empty inputs gracefully so the map
  // never crashes if a User object is missing an id field.
  if (!s) return 0;
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function ownerColor(ownerId: string, alpha = 0.5): string {
  const h = hashString(ownerId) % 360;
  const s = 65;
  const l = 50;
  return `hsla(${h}, ${s}%, ${l}%, ${alpha})`;
}

export function ownerStroke(ownerId: string): string {
  const h = hashString(ownerId) % 360;
  return `hsl(${h}, 70%, 35%)`;
}

// ---------- MapCanvas component ----------

export interface MapCanvasHandle {
  panTo: (lat: number, lng: number) => void;
  fitBounds: (bbox: BoundingBox) => void;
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
  loopClosed?: boolean;
  selectedTerritoryId?: string | null;
  onTerritoryClick?: (t: Territory) => void;
  onMapClick?: (latlng: LatLng) => void;
  showUserControls?: boolean;
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  {
    className,
    center,
    zoom = 16,
    userLocation,
    territories = [],
    activeRunPath = [],
    loopClosed = false,
    selectedTerritoryId = null,
    onTerritoryClick,
    onMapClick,
    showUserControls = true,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // View state in projected meters
  const viewRef = useRef({
    cx: center ? lngToX(center.lng) : lngToX(0),
    cy: center ? latToY(center.lat) : latToY(0),
    zoom,
  });
  const [, forceRender] = useState(0);
  const rerender = useCallback(() => forceRender((n) => n + 1), []);

  // Resize handling
  const sizeRef = useRef({ w: 800, h: 600, dpr: 1 });

  useEffect(() => {
    if (center) {
      viewRef.current.cx = lngToX(center.lng);
      viewRef.current.cy = latToY(center.lat);
    }
  }, [center]);

  useEffect(() => {
    if (zoom) viewRef.current.zoom = zoom;
  }, [zoom]);

  // ---------- Draw ----------
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { w, h, dpr } = sizeRef.current;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = "#e8eef3";
    ctx.fillRect(0, 0, w, h);

    const view = viewRef.current;
    const scale = Math.pow(2, view.zoom) / 2; // pixels per meter
    const halfW = w / 2;
    const halfH = h / 2;

    // Convert world meters → canvas pixels
    const project = (x: number, y: number): [number, number] => {
      return [halfW + (x - view.cx) * scale, halfH + (view.cy - y) * scale];
    };

    // ---------- Grid lines ----------
    drawGrid(ctx, w, h, view, scale, project);

    // ---------- Watermark ----------
    ctx.fillStyle = "rgba(80, 100, 120, 0.55)";
    ctx.font = "11px ui-monospace, monospace";
    ctx.fillText(`Ranova · z${view.zoom.toFixed(1)}`, 8, h - 12);

    // ---------- Territories ----------
    for (const t of territories) {
      drawTerritory(ctx, t, project, selectedTerritoryId === t.id);
    }

    // ---------- Active run path ----------
    if (activeRunPath.length > 0) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = loopClosed ? "#16a34a" : "#dc2626";
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let i = 0; i < activeRunPath.length; i++) {
        const p = activeRunPath[i];
        const [px, py] = project(lngToX(p.lng), latToY(p.lat));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Start point marker
      const first = activeRunPath[0];
      const [sx, sy] = project(lngToX(first.lng), latToY(first.lat));
      ctx.fillStyle = loopClosed ? "#16a34a" : "#dc2626";
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Current point marker (pulsing dot)
      const last = activeRunPath[activeRunPath.length - 1];
      const [lx, ly] = project(lngToX(last.lng), latToY(last.lat));
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = loopClosed ? "#16a34a" : "#dc2626";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(lx, ly, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // ---------- User location ----------
    if (userLocation) {
      const [ux, uy] = project(lngToX(userLocation.lng), latToY(userLocation.lat));
      // Accuracy circle
      const accPx = Math.max(8, userLocation.accuracy * scale);
      ctx.fillStyle = "rgba(59, 130, 246, 0.18)";
      ctx.beginPath();
      ctx.arc(ux, uy, accPx, 0, Math.PI * 2);
      ctx.fill();
      // User dot
      ctx.fillStyle = "#3b82f6";
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ux, uy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }, [activeRunPath, loopClosed, selectedTerritoryId, territories, userLocation]);

  // Keep a ref to the latest draw function so the ResizeObserver (mounted
  // once) always calls the freshest version without re-subscribing.
  const drawRef = useRef(draw);
  useEffect(() => { drawRef.current = draw; }, [draw]);

  // Redraw on data changes
  useEffect(() => {
    draw();
  }, [draw]);

  // ---------- Resize observer ----------
  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(() => {
      const c = containerRef.current;
      if (!c) return;
      const rect = c.getBoundingClientRect();
      sizeRef.current.w = rect.width;
      sizeRef.current.h = rect.height;
      sizeRef.current.dpr = window.devicePixelRatio || 1;
      drawRef.current();
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  // ---------- Imperative API ----------
  useImperativeHandle(ref, () => ({
    panTo: (lat: number, lng: number) => {
      viewRef.current.cx = lngToX(lng);
      viewRef.current.cy = latToY(lat);
      draw();
    },
    fitBounds: (bbox: BoundingBox) => {
      const x1 = lngToX(bbox.west);
      const x2 = lngToX(bbox.east);
      const y1 = latToY(bbox.south);
      const y2 = latToY(bbox.north);
      const dx = x2 - x1;
      const dy = y2 - y1;
      viewRef.current.cx = (x1 + x2) / 2;
      viewRef.current.cy = (y1 + y2) / 2;
      const { w, h } = sizeRef.current;
      const scaleX = w / Math.max(dx, 1);
      const scaleY = h / Math.max(dy, 1);
      const s = Math.min(scaleX, scaleY) * 0.8;
      // scale = 2^zoom / 2 → zoom = log2(scale * 2)
      viewRef.current.zoom = Math.max(1, Math.min(20, Math.log2(s * 2)));
      rerender();
      draw();
    },
    getZoom: () => viewRef.current.zoom,
    setZoom: (z: number) => {
      viewRef.current.zoom = Math.max(1, Math.min(20, z));
      draw();
    },
  }), [draw, rerender]);

  // ---------- Pan / Zoom interactions ----------
  const dragStateRef = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      x: e.clientX,
      y: e.clientY,
      cx: viewRef.current.cx,
      cy: viewRef.current.cy,
    };
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragStateRef.current) return;
    const { w, h } = sizeRef.current;
    const scale = Math.pow(2, viewRef.current.zoom) / 2;
    const dxPx = e.clientX - dragStateRef.current.x;
    const dyPx = e.clientY - dragStateRef.current.y;
    viewRef.current.cx = dragStateRef.current.cx - dxPx / scale;
    viewRef.current.cy = dragStateRef.current.cy + dyPx / scale;
    draw();
  }, [draw]);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    dragStateRef.current = null;
  }, []);

  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.5 : 0.5;
    viewRef.current.zoom = Math.max(1, Math.min(20, viewRef.current.zoom + delta));
    draw();
  }, [draw]);

  // ---------- Click handling ----------
  const onClick = useCallback((e: React.MouseEvent) => {
    if (dragStateRef.current) return; // safety
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { w, h } = sizeRef.current;
    const scale = Math.pow(2, viewRef.current.zoom) / 2;
    const x = viewRef.current.cx + (px - w / 2) / scale;
    const y = viewRef.current.cy - (py - h / 2) / scale;
    const lat = yToLat(y);
    const lng = xToLng(x);

    // Check territory hit
    let hit: Territory | null = null;
    for (const t of territories) {
      if (pointInTerritory(lat, lng, t)) {
        hit = t;
        break;
      }
    }
    if (hit) {
      onTerritoryClick?.(hit);
    } else {
      onMapClick?.({ lat, lng });
    }
  }, [onMapClick, onTerritoryClick, territories]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", touchAction: "none" }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onWheel={onWheel}
        onClick={onClick}
        style={{ display: "block", width: "100%", height: "100%", cursor: "grab" }}
      />
      {showUserControls && (
        <div className="absolute right-3 top-3 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => { viewRef.current.zoom = Math.min(20, viewRef.current.zoom + 1); draw(); }}
            className="h-9 w-9 rounded-md border border-slate-300 bg-white text-lg font-bold shadow-sm hover:bg-slate-50"
            aria-label="Zoom in"
          >+</button>
          <button
            type="button"
            onClick={() => { viewRef.current.zoom = Math.max(1, viewRef.current.zoom - 1); draw(); }}
            className="h-9 w-9 rounded-md border border-slate-300 bg-white text-lg font-bold shadow-sm hover:bg-slate-50"
            aria-label="Zoom out"
          >−</button>
        </div>
      )}
    </div>
  );
});

// ---------- Drawing helpers ----------

function drawGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  view: { cx: number; cy: number; zoom: number },
  scale: number,
  project: (x: number, y: number) => [number, number],
) {
  // Choose a grid spacing in meters based on zoom
  const targetPx = 80;
  const targetM = targetPx / scale;
  const candidates = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
  let spacing = candidates[0];
  for (const c of candidates) {
    if (c >= targetM) { spacing = c; break; }
    spacing = c;
  }
  ctx.strokeStyle = "rgba(100, 120, 140, 0.18)";
  ctx.lineWidth = 1;
  ctx.fillStyle = "rgba(60, 80, 100, 0.4)";
  ctx.font = "10px ui-monospace, monospace";

  // Vertical lines
  const startX = Math.floor((view.cx - (w / 2) / scale) / spacing) * spacing;
  const endX = view.cx + (w / 2) / scale;
  for (let x = startX; x <= endX; x += spacing) {
    const [px] = project(x, 0);
    if (px < 0 || px > w) continue;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
    const label = formatDistance(x);
    ctx.fillText(label, px + 3, 12);
  }
  // Horizontal lines
  const startY = Math.floor((view.cy - (h / 2) / scale) / spacing) * spacing;
  const endY = view.cy + (h / 2) / scale;
  for (let y = startY; y <= endY; y += spacing) {
    const [, py] = project(0, y);
    if (py < 0 || py > h) continue;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    ctx.stroke();
  }
}

function formatDistance(meters: number): string {
  if (Math.abs(meters) >= 1000) return `${(meters / 1000).toFixed(0)}km`;
  return `${meters.toFixed(0)}m`;
}

function drawTerritory(
  ctx: CanvasRenderingContext2D,
  t: Territory,
  project: (x: number, y: number) => [number, number],
  selected: boolean,
) {
  const polys = t.polygon.type === "Polygon"
    ? [t.polygon.coordinates as [number, number][][]]
    : (t.polygon as unknown as GeoJSONMultiPolygon).coordinates;

  ctx.fillStyle = ownerColor(t.ownerId, 0.4);
  ctx.strokeStyle = ownerStroke(t.ownerId);
  ctx.lineWidth = selected ? 3 : 1.5;
  ctx.lineJoin = "round";

  for (const ring of polys) {
    if (!ring || ring.length === 0) continue;
    ctx.beginPath();
    const outer = ring[0];
    for (let i = 0; i < outer.length; i++) {
      const [lng, lat] = outer[i];
      const [px, py] = project(lngToX(lng), latToY(lat));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    if (selected) {
      ctx.shadowColor = "rgba(0,0,0,0.3)";
      ctx.shadowBlur = 8;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
}

/** Point-in-polygon test using ray casting. Handles multi-polygon territories. */
export function pointInTerritory(lat: number, lng: number, t: Territory): boolean {
  const polys = t.polygon.type === "Polygon"
    ? [t.polygon.coordinates as [number, number][][]]
    : (t.polygon as unknown as GeoJSONMultiPolygon).coordinates;
  for (const ring of polys) {
    if (!ring || ring.length === 0) continue;
    if (pointInRing(lat, lng, ring[0])) {
      // Check holes
      let inHole = false;
      for (let i = 1; i < ring.length; i++) {
        if (pointInRing(lat, lng, ring[i])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

function pointInRing(lat: number, lng: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export { lngToX, latToY, xToLng, yToLat };
