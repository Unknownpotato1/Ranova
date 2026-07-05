// Color helpers for territory ownership — shared across all components
// (used by MapCanvas equivalent, Leaderboard, Profile, CaptureResultDialog,
//  MapView legend, etc.). Deterministic per-ownerId so the same user always
//  gets the same color on every render.

function hashString(s: string): number {
  // Defensive: handle undefined/null/empty inputs gracefully.
  if (!s) return 0;
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/** Returns an HSL color string for the owner (deterministic per ownerId). */
export function ownerColor(ownerId: string, alpha = 0.5): string {
  const h = hashString(ownerId) % 360;
  const s = 65;
  const l = 50;
  return `hsla(${h}, ${s}%, ${l}%, ${alpha})`;
}

/** Darker variant of ownerColor, used for polygon stroke/border. */
export function ownerStroke(ownerId: string): string {
  const h = hashString(ownerId) % 360;
  return `hsl(${h}, 70%, 35%)`;
}

/** Returns { fill, stroke } as separate values for convenience. */
export function ownerColors(ownerId: string, fillAlpha = 0.5) {
  return {
    fill: ownerColor(ownerId, fillAlpha),
    stroke: ownerStroke(ownerId),
  };
}
