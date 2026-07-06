"use client";

import { useEffect, useRef, useState, useCallback } from "react";

export interface GeoWatch {
  lat: number;
  lng: number;
  timestamp: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
}

export interface GeolocationState {
  supported: boolean;
  permission: PermissionState | "unknown" | "denied" | "granted" | "prompt";
  current: GeoWatch | null;
  error: string | null;
  watchId: number | null;
}

interface UseGeolocationOpts {
  enabled: boolean;
  /** Called for every new GPS sample. */
  onUpdate?: (g: GeoWatch) => void;
  highAccuracy?: boolean;
}

/**
 * Continuous watchPosition. Returns the latest sample and a callback for
 * receiving updates. Cleans up on unmount.
 */
export function useGeolocation({
  enabled,
  onUpdate,
  highAccuracy = true,
}: UseGeolocationOpts): GeolocationState & { stop: () => void } {
  const [state, setState] = useState<GeolocationState>({
    supported: typeof navigator !== "undefined" && !!navigator.geolocation,
    permission: "unknown",
    current: null,
    error: null,
    watchId: null,
  });
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  const stop = useCallback(() => {
    setState((s) => {
      if (s.watchId !== null && typeof navigator !== "undefined") {
        navigator.geolocation.clearWatch(s.watchId);
      }
      return { ...s, watchId: null, current: null };
    });
  }, []);

  useEffect(() => {
    if (!enabled) {
      // Just clear state via the cleanup function below (which runs on the
      // previous render). Don't call setState synchronously here.
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      return;
    }

    // Try to read permission status
    if (navigator.permissions) {
      navigator.permissions
        .query({ name: "geolocation" as PermissionName })
        .then((p) => {
          setState((s) => ({ ...s, permission: p.state }));
          p.onchange = () => {
            setState((s) => ({ ...s, permission: p.state }));
          };
        })
        .catch(() => {
          // permissions API not supported for geolocation on some browsers
        });
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const g: GeoWatch = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          timestamp: pos.timestamp,
          accuracy: pos.coords.accuracy ?? 0,
          speed: pos.coords.speed,
          heading: pos.coords.heading,
        };
        setState((s) => ({ ...s, current: g, error: null }));
        onUpdateRef.current?.(g);
      },
      (err) => {
        const msgs: Record<number, string> = {
          1: "Location permission denied. Enable GPS permissions in your browser.",
          2: "Position unavailable. Check GPS / network.",
          3: "Location request timed out.",
        };
        setState((s) => ({
          ...s,
          error: msgs[err.code] ?? err.message,
          permission: err.code === 1 ? "denied" : s.permission,
        }));
      },
      {
        enableHighAccuracy: highAccuracy,
        maximumAge: 1000,
        timeout: 15000,
      },
    );
    setState((s) => ({ ...s, watchId, supported: true }));

    return () => {
      navigator.geolocation.clearWatch(watchId);
      // When the watch is torn down (either enabled=false or unmount),
      // clear the current sample so consumers don't show a stale position.
      setState((s) => ({ ...s, watchId: null, current: null }));
    };
  }, [enabled, highAccuracy]);

  return { ...state, stop };
}
