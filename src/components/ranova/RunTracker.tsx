"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useGeolocation, type GeoWatch } from "@/hooks/use-geolocation";
import { useAppStore } from "@/lib/store";
import { checkLoopClosure, pathDistanceMeters, haversineMeters } from "@/lib/geo/geometry";
import { DEFAULT_CAPTURE_CONFIG } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Play, Square, MapPin, AlertTriangle, CheckCircle2, Activity, Timer, Gauge } from "lucide-react";

interface RunTrackerProps {
  onComplete: (path: Array<{ lat: number; lng: number; timestamp: number; accuracy: number }>) => void;
}

export function RunTracker({ onComplete }: RunTrackerProps) {
  const isTracking = useAppStore((s) => s.isTracking);
  const activeRunPath = useAppStore((s) => s.activeRunPath);
  const startRun = useAppStore((s) => s.startRun);
  const appendRunPoint = useAppStore((s) => s.appendRunPoint);
  const stopRun = useAppStore((s) => s.stopRun);
  const resetRun = useAppStore((s) => s.resetRun);
  const userLocation = useAppStore((s) => s.userLocation);
  const setUserLocation = useAppStore((s) => s.setUserLocation);
  const showToast = useAppStore((s) => s.showToast);
  const units = useAppStore((s) => s.units);

  const [loopClosed, setLoopClosed] = useState(false);
  const [closureCheck, setClosureCheck] = useState<{ closed: boolean; reason?: string; distanceToStartM: number } | null>(null);
  const completedRef = useRef(false);

  // Always track location when component is mounted (so the map has a position)
  // but only collect run points when isTracking is true.
  const handleGeoUpdate = useCallback((g: GeoWatch) => {
    setUserLocation({ lat: g.lat, lng: g.lng, accuracy: g.accuracy });
    if (useAppStore.getState().isTracking && !completedRef.current) {
      const last = useAppStore.getState().activeRunPath[useAppStore.getState().activeRunPath.length - 1];
      // Skip if duplicate of last point
      if (last && last.lat === g.lat && last.lng === g.lng) return;
      // Skip if movement is below noise threshold (1.5m) — avoids jitter inflating distance
      if (last && haversineMeters({ lat: last.lat, lng: last.lng }, { lat: g.lat, lng: g.lng }) < 1.5 && last !== useAppStore.getState().activeRunPath[0]) {
        return;
      }
      appendRunPoint({
        lat: g.lat,
        lng: g.lng,
        timestamp: g.timestamp,
        accuracy: g.accuracy,
      });
    }
  }, [appendRunPoint, setUserLocation]);

  useGeolocation({ enabled: true, onUpdate: handleGeoUpdate });

  // Loop closure check
  useEffect(() => {
    if (!isTracking || activeRunPath.length < 4) {
      setLoopClosed(false);
      setClosureCheck(null);
      return;
    }
    const check = checkLoopClosure(activeRunPath, DEFAULT_CAPTURE_CONFIG);
    setClosureCheck(check);
    if (check.closed && !completedRef.current) {
      setLoopClosed(true);
      completedRef.current = true;
      // Auto-stop after short delay so user sees the closure
      setTimeout(() => {
        const finalPath = useAppStore.getState().activeRunPath;
        onComplete(finalPath);
      }, 600);
    }
  }, [activeRunPath, isTracking, onComplete]);

  // Live stats
  const stats = useMemo(() => {
    const distanceM = pathDistanceMeters(activeRunPath);
    const start = activeRunPath[0]?.timestamp ?? Date.now();
    const end = activeRunPath[activeRunPath.length - 1]?.timestamp ?? Date.now();
    const durationSec = Math.max(0.1, (end - start) / 1000);
    const avgSpeedKmh = distanceM > 0 ? (distanceM / 1000) / (durationSec / 3600) : 0;
    const paceSecPerKm = avgSpeedKmh > 0.5 ? durationSec / (distanceM / 1000) : 0;
    return { distanceM, durationSec, avgSpeedKmh, paceSecPerKm, pointCount: activeRunPath.length };
  }, [activeRunPath]);

  const handleStart = useCallback(() => {
    if (!userLocation) {
      showToast("Waiting for GPS signal — try again in a moment.", "error");
      return;
    }
    completedRef.current = false;
    setLoopClosed(false);
    startRun({
      lat: userLocation.lat,
      lng: userLocation.lng,
      timestamp: Date.now(),
      accuracy: userLocation.accuracy,
    });
    showToast("Run started! Walk or run a loop back to your start point.", "success");
  }, [startRun, showToast, userLocation]);

  const handleStopManual = useCallback(() => {
    if (activeRunPath.length < 4) {
      showToast("Run too short to capture. Need to close a loop.", "error");
      resetRun();
      return;
    }
    const check = checkLoopClosure(activeRunPath, DEFAULT_CAPTURE_CONFIG);
    if (!check.closed) {
      showToast(`Loop not closed: ${check.reason ?? "too far from start"}. Run not captured.`, "error");
      resetRun();
      return;
    }
    completedRef.current = true;
    onComplete(activeRunPath);
  }, [activeRunPath, onComplete, resetRun, showToast]);

  const handleCancel = useCallback(() => {
    resetRun();
    completedRef.current = false;
    setLoopClosed(false);
    showToast("Run cancelled.", "default");
  }, [resetRun, showToast]);

  const fmtDistance = (m: number) => {
    if (units === "mi") return `${(m / 1609.34).toFixed(2)} mi`;
    return `${(m / 1000).toFixed(2)} km`;
  };
  const fmtDuration = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${m}:${String(s).padStart(2, "0")}`;
  };
  const fmtPace = (secPerKm: number) => {
    if (secPerKm <= 0) return "—";
    const m = Math.floor(secPerKm / 60);
    const s = Math.floor(secPerKm % 60);
    if (units === "mi") {
      const secPerMi = secPerKm * 1.60934;
      const mm = Math.floor(secPerMi / 60);
      const ss = Math.floor(secPerMi % 60);
      return `${mm}:${String(ss).padStart(2, "0")} /mi`;
    }
    return `${m}:${String(s).padStart(2, "0")} /km`;
  };

  return (
    <div className="space-y-3">
      {!isTracking && (
        <Card className="p-4">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <MapPin className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-base font-semibold">Start a Run</h3>
              <p className="text-sm text-muted-foreground">
                Walk or run a closed loop. When you return to your start point (within {DEFAULT_CAPTURE_CONFIG.loopClosureRadiusM}m), the enclosed area becomes your kingdom.
              </p>
            </div>
            <Button
              type="button"
              onClick={handleStart}
              disabled={!userLocation}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
              size="lg"
            >
              <Play className="mr-2 h-5 w-5" />
              {userLocation ? "Start Run" : "Waiting for GPS..."}
            </Button>
            <p className="text-xs text-muted-foreground">
              Min distance: {DEFAULT_CAPTURE_CONFIG.minLoopDistanceM}m · Min area: {(DEFAULT_CAPTURE_CONFIG.minEnclosedAreaKm2 * 1_000_000).toFixed(0)}m²
            </p>
          </div>
        </Card>
      )}

      {isTracking && (
        <>
          <Card className="p-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              <Stat
                icon={<Activity className="h-4 w-4" />}
                label="Distance"
                value={fmtDistance(stats.distanceM)}
              />
              <Stat
                icon={<Timer className="h-4 w-4" />}
                label="Time"
                value={fmtDuration(stats.durationSec)}
              />
              <Stat
                icon={<Gauge className="h-4 w-4" />}
                label="Pace"
                value={fmtPace(stats.paceSecPerKm)}
              />
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>{stats.pointCount} points · {stats.avgSpeedKmh.toFixed(1)} km/h</span>
              {closureCheck && !closureCheck.closed && (
                <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-300">
                  <AlertTriangle className="mr-1 h-3 w-3" />
                  {closureCheck.reason}
                </Badge>
              )}
              {loopClosed && (
                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300">
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  Loop closed!
                </Badge>
              )}
            </div>
          </Card>

          <div className="flex gap-2">
            <Button
              type="button"
              onClick={handleStopManual}
              className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
              size="lg"
            >
              <CheckCircle2 className="mr-2 h-5 w-5" />
              Capture Territory
            </Button>
            <Button
              type="button"
              onClick={handleCancel}
              variant="outline"
              size="lg"
            >
              <Square className="mr-2 h-4 w-4" />
              Cancel
            </Button>
          </div>

          {!userLocation && (
            <Card className="border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle className="mr-2 inline h-4 w-4" />
              GPS signal lost. Keep the app in the foreground and ensure you have a clear view of the sky.
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex flex-col items-center">
      <div className="flex items-center text-muted-foreground text-xs">{icon}<span className="ml-1">{label}</span></div>
      <div className="mt-1 font-mono text-lg font-bold tabular-nums">{value}</div>
    </div>
  );
}
