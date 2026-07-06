import type { GpsPoint, CaptureConfig } from "@/lib/types";
import { DEFAULT_CAPTURE_CONFIG } from "@/lib/types";
import { haversineMeters, pathDistanceMeters } from "./geometry";

export interface AntiCheatResult {
  ok: boolean;
  flagged: boolean;
  reason?: string;
  cleanedPath: GpsPoint[];
}

/**
 * Server-side anti-cheat validation. Runs entirely on the raw path before
 * any polygon is built — the client cannot be trusted to self-police.
 *
 * Checks performed:
 *   1. Reject points with accuracy > minGpsAccuracyM (smooth/exclude, don't trust)
 *   2. Reject runs with sustained speed > maxPlausibleSpeedKmh
 *   3. Reject runs with too few points per minute (teleport-style spoofing)
 *   4. Reject runs that contain obvious teleport jumps (single-step > maxJumpM)
 *
 * The cleaned path is returned so the caller can build a polygon from it.
 */
export function validateRun(
  rawPath: GpsPoint[],
  config: CaptureConfig = DEFAULT_CAPTURE_CONFIG,
  opts: { maxJumpM?: number } = {},
): AntiCheatResult {
  const maxJumpM = opts.maxJumpM ?? 500; // any single hop > 500m is a teleport
  if (rawPath.length < 4) {
    return {
      ok: false,
      flagged: true,
      reason: "Path too short to be a valid run",
      cleanedPath: rawPath,
    };
  }

  // ----- 1. Accuracy filter -----
  const cleaned = rawPath.filter((p) => p.accuracy > 0 && p.accuracy <= config.minGpsAccuracyM);
  if (cleaned.length < 4) {
    return {
      ok: false,
      flagged: true,
      reason: `Too few high-accuracy GPS points (${cleaned.length}/${rawPath.length})`,
      cleanedPath: cleaned,
    };
  }

  // ----- 2. Single-step teleport detection (runs before speed check so
  // teleport jumps are reported with a clear "teleport" reason, not folded
  // into the average-speed number). -----
  let maxJump = 0;
  let maxJumpIdx = -1;
  for (let i = 1; i < cleaned.length; i++) {
    const a = { lat: cleaned[i - 1].lat, lng: cleaned[i - 1].lng };
    const b = { lat: cleaned[i].lat, lng: cleaned[i].lng };
    const d = haversineMeters(a, b);
    if (d > maxJump) {
      maxJump = d;
      maxJumpIdx = i;
    }
  }
  if (maxJump > maxJumpM) {
    return {
      ok: false,
      flagged: true,
      reason: `Teleport-like jump detected: ${Math.round(maxJump)}m between points ${maxJumpIdx - 1} and ${maxJumpIdx}`,
      cleanedPath: cleaned,
    };
  }

  // ----- 3. Plausible speed (sustained) -----
  const start = cleaned[0];
  const end = cleaned[cleaned.length - 1];
  const durationSec = Math.max((end.timestamp - start.timestamp) / 1000, 1);
  const distanceM = pathDistanceMeters(cleaned);
  const avgSpeedKmh = (distanceM / 1000) / (durationSec / 3600);

  if (avgSpeedKmh > config.maxPlausibleSpeedKmh) {
    return {
      ok: false,
      flagged: true,
      reason: `Average speed ${avgSpeedKmh.toFixed(1)} km/h exceeds threshold ${config.maxPlausibleSpeedKmh} km/h`,
      cleanedPath: cleaned,
    };
  }

  // ----- 4. Point density (anti-teleport) -----
  const durationMin = durationSec / 60;
  const pointsPerMin = cleaned.length / Math.max(durationMin, 0.001);
  if (pointsPerMin < config.minPointsPerMinute) {
    return {
      ok: false,
      flagged: true,
      reason: `Point density ${pointsPerMin.toFixed(1)}/min below threshold ${config.minPointsPerMinute}/min`,
      cleanedPath: cleaned,
    };
  }

  return {
    ok: true,
    flagged: false,
    cleanedPath: cleaned,
  };
}

/** Returns true if the user has captured within the cooldown window. */
export function isInCooldown(
  lastCaptureAt: number | null,
  now: number = Date.now(),
  config: CaptureConfig = DEFAULT_CAPTURE_CONFIG,
): boolean {
  if (!lastCaptureAt) return false;
  const elapsedSec = (now - lastCaptureAt) / 1000;
  return elapsedSec < config.captureCooldownSec;
}

export function cooldownRemainingSec(
  lastCaptureAt: number | null,
  now: number = Date.now(),
  config: CaptureConfig = DEFAULT_CAPTURE_CONFIG,
): number {
  if (!lastCaptureAt) return 0;
  const elapsedSec = (now - lastCaptureAt) / 1000;
  return Math.max(0, config.captureCooldownSec - elapsedSec);
}
