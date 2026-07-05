# Ranova — Territory Capture Running PWA

> Walk or run a closed loop. The enclosed area becomes your **kingdom**. Other
> runners can invade and steal your land by running a loop that overlaps it.
> Run regularly to defend or expand your territory.

A GPS-based territory-capture game inspired by Ingress and Land Grab Run.
Built as a Progressive Web App — installable on Android and iOS, works
offline for the app shell (live GPS tracking obviously needs a GPS lock).

## Features

- **Live GPS run tracking** with real-time map drawing, distance / duration / pace stats.
- **Loop closure detection** — automatically captures when you return within 25 m of your start point (configurable).
- **Server-side territory capture** with anti-cheat validation (the client cannot lie about its path).
- **Conflict resolution** — overlapping territories are shrunk via `turf.difference`; the attacker gains `union(existing, newLoop)`.
- **Color-coded map** of all nearby kingdoms, color per owner.
- **Leaderboards** (global, ranked by total area owned).
- **Profile** with stats, streaks, badges, run history.
- **Push notifications** (in-app + FCM-ready) when your territory is invaded.
- **PWA**: installable, offline shell caching, web manifest, service worker.
- **Mobile-first responsive UI** with bottom navigation.

---

## Tech Stack

| Layer        | Choice                                                       |
|--------------|-------------------------------------------------------------|
| Frontend     | Next.js 16 (App Router) · React 19 · TypeScript · Tailwind  |
| UI           | shadcn/ui · Lucide icons                                    |
| Maps         | Google Maps JavaScript API via `@react-google-maps/api`. **API key required** (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`). Missing key shows a clear in-app message. |
| Geometry     | `@turf/turf` for polygon ops (intersect, union, difference, area, simplify) |
| Spatial      | `geofire-common` for geohash-based viewport queries         |
| Backend      | Next.js API routes (Node.js runtime) — Cloud Functions equivalent |
| Auth         | Email-based session (sandbox). Drop-in Firebase Auth support. |
| Persistence  | Server in-memory data layer (sandbox). Drop-in Firestore support. |
| PWA          | Manual service worker + web manifest (no `next-pwa` needed) |

---

## Quickstart (local dev)

```bash
# 1. Install dependencies
bun install

# 2. Copy env vars and add your Google Maps API key (REQUIRED for the map)
cp .env.example .env.local
# Edit .env.local:
#   - NEXT_PUBLIC_GOOGLE_MAPS_API_KEY — required for the map. Get one at
#     https://console.cloud.google.com/google/maps-apis/credentials
#     (enable "Maps JavaScript API", create credentials, restrict to
#     your domain + localhost).
#   - Firebase / FCM keys — optional for local dev.

# 3. Run dev server
bun run dev

# 4. Open http://localhost:3000
```

You'll see the auth screen. Use any email (no password) or click "Continue as Guest".

> **GPS caveat:** Geolocation requires HTTPS (or `localhost`). In dev,
> `localhost` works. In production, Vercel's HTTPS works. iOS Safari
> additionally requires user permission for each session.

---

## Architecture

```
src/
  app/
    page.tsx              ← Single-page app entry (tabbed SPA)
    layout.tsx            ← Root layout, PWA metadata
    api/                  ← Server-side API routes (= Cloud Functions)
      capture/route.ts        — POST a run, server validates + applies capture
      auth/login/route.ts     — Email-based sign-in (sandbox)
      users/route.ts          — GET user profile
      territories/route.ts    — GET territories in bbox (viewport query)
      runs/route.ts           — GET run history for a user
      leaderboard/route.ts    — GET global leaderboard
      notifications/route.ts  — GET / POST notifications
      seed/route.ts           — POST to seed demo AI players (dev only)
  lib/
    types.ts              ← Firestore document types + DEFAULT_CAPTURE_CONFIG
    db.ts                 ← DataLayer interface + ServerInMemoryDataLayer
    store.ts              ← Zustand store (client state)
    colors.ts             ← Per-owner color helpers (deterministic hash → HSL)
    geo/
      geometry.ts         ← Turf-based polygon ops, loop closure, simplification
      anti-cheat.ts       ← Server-side validation (speed / accuracy / density / teleport)
      capture.ts          ← Conflict resolution (the actual capture rule)
      geohash.ts          ← Geohash helpers for viewport queries
  components/
    ranova/
      GoogleMapsProvider.tsx ← Loads Google Maps JS API once + missing-key fallback
      MapCanvas.tsx       ← GoogleMap-based renderer (Polygon, Polyline, InfoWindow)
      MapView.tsx         ← Map + viewport-based territory loading + run panel orchestration
      RunTracker.tsx      ← GPS tracking + live stats + loop closure UI
      AuthGate.tsx        ← Sign-in screen
      BottomNav.tsx       ← Mobile bottom tab navigation
      Leaderboard.tsx     ← Global leaderboard view
      Profile.tsx         ← User profile + stats + badges + run history
      Notifications.tsx   ← In-app notification center
      CaptureResultDialog.tsx — Result modal after a capture attempt
      InstallPrompt.tsx   ← PWA install banner
      Toast.tsx           ← Lightweight toast notifications
  hooks/
    use-geolocation.ts    ← watchPosition wrapper
  tests/
    geometry.test.ts      ← 23 tests — polygon intersection edge cases
    capture.test.ts       ← 20 tests — capture rule + anti-cheat + streaks
public/
  manifest.json          ← PWA manifest
  sw.js                  ← Service worker (app-shell caching)
  icons/                 ← PWA icons (SVG, crisp at any size)
functions/               ← Cloud Functions reference (see below)
firestore/               ← Firestore security rules + indexes
```

---

## Capture Rule (the heart of the game)

When a runner completes a closed loop:

1. **Anti-cheat validation** (server-side, in `src/lib/geo/anti-cheat.ts`):
   - Filter out GPS samples with `accuracy > 50 m` (configurable).
   - Reject if any single hop is `> 500 m` (teleport detection).
   - Reject if average speed `> 25 km/h` (implausible sustained pace).
   - Reject if point density `< 8 points/minute` (low-density spoofing).
   - Enforce per-user cooldown: max 1 capture-eligible run every 5 minutes.

2. **Loop closure** (server re-validates):
   - Distance from start point must be `≤ 25 m` (configurable).
   - Total path distance must be `≥ 400 m` (configurable).
   - Enclosed area must be `≥ 0.005 km²` (~5,000 m²).

3. **Polygon construction** (server-side):
   - Douglas-Peucker simplification (`turf.simplify`) at 5 m tolerance.
   - Convert to GeoJSON Polygon, close the ring if not already closed.

4. **Conflict resolution** (server-side, in `src/lib/geo/capture.ts`):
   - For every other player's territory `O_i` that intersects the new loop `L`:
     - `O_i' = O_i − L` (turf.difference)
     - If `area(O_i') < 0.00001 km²`, delete `O_i` (fully consumed).
     - Otherwise update `O_i` to `O_i'`.
     - Send a `territory_lost` notification to the loser.
   - Attacker's new territory = `union(existing_attacker_territory, L)` (turf.union).
     - If the attacker has no existing territory, create a new one with just `L`.
     - Otherwise replace the attacker's existing territory polygon with the union.

5. **Stats update**:
   - Attacker's `totalAreaKm2` = sum of all their territories' areas.
   - Streak: if `lastRunDate` is yesterday → `+1`; if today → no change; otherwise reset to `1`.

### Configurable thresholds

All thresholds live in `src/lib/types.ts` (`DEFAULT_CAPTURE_CONFIG`). Override
via env vars if needed (see `.env.example`):

```ts
{
  loopClosureRadiusM: 25,        // distance-to-start to consider loop closed
  minLoopDistanceM: 400,         // minimum path distance
  minEnclosedAreaKm2: 0.005,     // minimum enclosed area (~5,000 m²)
  pathSimplificationToleranceM: 5, // Douglas-Peucker tolerance
  maxPlausibleSpeedKmh: 25,      // reject runs above this average speed
  minGpsAccuracyM: 50,           // reject GPS samples worse than this
  minPointsPerMinute: 8,         // reject low-density runs
  captureCooldownSec: 300,       // per-user capture cooldown (5 min)
}
```

---

## Anti-Cheat Thresholds (tuning guide)

| Threshold                | Default | When to increase                                  | When to decrease                                |
|--------------------------|---------|---------------------------------------------------|-------------------------------------------------|
| `maxPlausibleSpeedKmh`   | 25      | You allow cycling / e-bike capture                | You suspect scooter cheats                      |
| `minGpsAccuracyM`        | 50      | Rural users with poor GPS report false negatives  | Urban canyon environments with reflective paths |
| `minPointsPerMinute`     | 8       | Older phones with slow GPS chips keep failing     | Suspect high-frequency spoofers                 |
| `captureCooldownSec`     | 300     | You want to limit spam more aggressively          | Power users want to chain captures              |
| `loopClosureRadiusM`     | 25      | GPS is noisy in your area, real closures miss     | You want tighter precision                      |
| `minEnclosedAreaKm2`     | 0.005   | Tiny "instant loops" are passing through          | Short city-block runs are getting rejected      |
| `minLoopDistanceM`       | 400     | You want longer minimum exercise                  | You want to allow quick lunch-break runs        |

The `maxJumpM` teleport threshold (default 500 m) is hardcoded in
`anti-cheat.ts` — adjust if you have legitimate scenarios where runners
teleport (e.g. car transfers mid-run).

---

## Map Provider

Ranova renders the map with the **Google Maps JavaScript API** via
`@react-google-maps/api`. A valid API key is **required** for the map to
render — set `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` in your environment.

If the key is missing or invalid at runtime, the map area shows a clear
in-app message ("Google Maps API key missing" with a link to Google Cloud
Console) instead of a silent blank screen. All the other UI tabs
(Leaderboard, Profile, Notifications) still work without a key.

### Getting a Google Maps API key

1. Open [Google Cloud Console → Credentials](https://console.cloud.google.com/google/maps-apis/credentials).
2. Create or select a project.
3. **Create Credentials → API key**.
4. Enable the **Maps JavaScript API** for that key (Library → search for "Maps JavaScript API" → Enable).
5. Restrict the key:
   - **Application restrictions**: HTTP referrer — add `http://localhost:3000/*` for dev and `https://your-app.vercel.app/*` for prod.
   - **API restrictions**: restrict to "Maps JavaScript API" only.
6. Paste the key into `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` in `.env.local`.

### What's rendered on the map

- **Territories**: each territory's GeoJSON polygon is rendered as a Google
  Maps `<Polygon>` overlay, color-coded per owner (deterministic hash → HSL).
- **Live run path**: while a run is in progress, the GPS path is drawn as a
  `<Polyline>` (red), updating in real time as new points stream in. A start
  marker and current-position marker are also drawn.
- **Closed-loop preview**: when the loop closes (within 25 m of start), the
  path is re-rendered as a green `<Polygon>` preview so the user sees what
  they're about to capture before submitting.
- **User location**: a blue dot with an accuracy circle (rendered via
  `google.maps.Circle` for the radius, since the API doesn't have a
  first-party accuracy overlay component).
- **InfoWindows**: clicking a territory opens a Google Maps `<InfoWindow>`
  with owner name, area, capture date, and last-defended date.

### Viewport-based territory loading

`<GoogleMap>`'s `onIdle` event fires after the user finishes a pan/zoom
gesture. `MapCanvas` debounces this (500 ms) and calls
`onViewportChanged(bbox)` → `MapView` fetches `/api/territories?north=…&south=…&east=…&west=…`
and updates the polygons. We also dedupe identical bboxes so tiny movements
that round to the same bounds don't trigger re-fetches.

### Custom map controls

Zoom in/out, recenter, "fit my territories", and the legend toggle all sit
as HTML buttons overlaid on the Google Map (top-right corner). They call
the imperative Google Maps API (`map.setZoom`, `map.panTo`,
`map.fitBounds`) via a `forwardRef` handle on `MapCanvas` — same API
contract the old canvas version exposed.

---

## PWA Caveats (READ THIS BEFORE SHIPPING)

### iOS Safari

- **Background GPS is paused.** When the user locks the screen, switches
  apps, or even just backgrounds Safari, `watchPosition` stops firing.
  The app shows a persistent warning banner during runs: "Keep app in
  foreground. iOS pauses GPS in background. Don't lock your screen."
- **No push notifications** for PWA on iOS < 16.4. As of iOS 16.4+,
  Web Push is supported but only when the app is installed to the home
  screen and the user has explicitly granted notification permission.
- **No `beforeinstallprompt` event on iOS.** The "Install" banner won't
  appear — iOS users need to manually use Share → Add to Home Screen.
  The app shows a hint card on iOS instead.
- **Service Worker limitations.** iOS SW cache size is capped at ~50 MB.

### Android Chrome

- Full PWA support including background GPS (within reason — the OS
  will still kill background tabs aggressively).
- `beforeinstallprompt` works — the install banner appears automatically.
- Web Push works via FCM.

### Mitigations implemented

- The UI keeps the screen awake via a visible "tracking" indicator (no
  Wake Lock API — too inconsistent across browsers).
- Run path is buffered locally (Zustand) so a brief GPS dropout doesn't
  lose data; the capture API route validates the full path server-side
  anyway.
- The service worker caches the app shell so users can review their
  profile, badges, and run history without network.

---

## Firebase / Firestore Wiring

The app ships with a server in-memory data layer (`ServerInMemoryDataLayer`
in `src/lib/db.ts`) so it runs out of the box. For production, swap in
Firestore:

1. Create a Firebase project at https://console.firebase.google.com.
2. Enable **Authentication** (email/password + Google provider).
3. Enable **Cloud Firestore** (production mode).
4. Deploy the security rules:
   ```bash
   firebase deploy --only firestore:rules
   ```
5. Deploy the indexes:
   ```bash
   firebase deploy --only firestore:indexes
   ```
6. Fill in `NEXT_PUBLIC_FIREBASE_*` env vars (see `.env.example`).
7. Implement `FirestoreDataLayer` in `src/lib/db.ts` satisfying the
   `DataLayer` interface. The contract is identical to
   `ServerInMemoryDataLayer` — same method signatures, same return types.
8. Replace the auth flow in `src/components/ranova/AuthGate.tsx` with
   Firebase Auth (`signInWithEmailAndPassword`, `signInWithPopup(GoogleAuthProvider)`).
9. Deploy Cloud Functions:
   ```bash
   cd functions && npm install
   firebase deploy --only functions
   ```
   The function in `functions/src/index.js` is the Firebase-deployable
   equivalent of `src/app/api/capture/route.ts`. Both share
   `src/lib/geo/capture.ts` as the source of truth.

### Firestore security model

Critical: **clients never write territories directly**. The Firestore
rules in `firestore/rules.firestore` enforce `allow write: if false` on
the `territories` collection. All territory mutations go through the
Cloud Function (or the Next.js API route, which uses the Admin SDK and
bypasses security rules).

---

## Testing

```bash
# Run all tests (43 tests across geometry + capture)
bun test tests/
```

Tests cover:

- **Geometry** (`tests/geometry.test.ts`, 23 tests):
  - Haversine distance
  - Path distance
  - `buildPolygon` ring closure
  - Polygon area
  - Boolean ops: intersect, union, difference (including multipolygon outputs)
  - Bounding box intersection
  - Loop closure detection
  - Path simplification

- **Capture logic** (`tests/capture.test.ts`, 20 tests):
  - Anti-cheat: too-few points, low-accuracy filter, impossible speed, teleport, normal path
  - Cooldown logic
  - Self-capture (no conflicts)
  - Conflict: partial overlap shrinks rival
  - Conflict: complete overlap deletes rival
  - Conflict: attacker's existing territory unions with new loop
  - Conflict: multiple defenders in one capture
  - Rejection: too-small enclosed area, active cooldown
  - Streak update logic (today, yesterday, older, no previous run, longest preservation)

The geometry/capture tests are the **highest-priority** tests in the app —
this is the code that decides who loses land. Add new edge cases here
when you find them in production.

---

## Build Order (suggested for future iterations)

1. ✅ Scaffold Next.js + Tailwind, deploy empty shell
2. ✅ Auth flow (email-based session)
3. ✅ Map view with user's current location
4. ✅ Run tracking + live path drawing
5. ✅ Loop closure detection + polygon generation
6. ✅ Firestore schema (data layer abstraction) + save territory
7. ✅ Server-side validation + conflict resolution (API route)
8. ✅ Leaderboards + profile page
9. ✅ PWA manifest + service worker + installability
10. ⚠️  Push notifications (FCM token registration UI stubbed; full FCM
       requires server key + VAPID — see `.env.example`)
11. ✅ Streaks, badges, dark mode (light/dark toggle in profile)

---

## Future Work (nice-to-haves, not implemented)

- **Clans/Teams**: team color-coding + team leaderboard.
- **Achievements beyond the 7 basic badges**: "largest single capture", "longest run", "most territories captured in a week".
- **Heatmap of run history** per user.
- **Weekly challenges** (e.g. "capture 3 territories this week") with progress tracking.
- **Share card**: auto-generate a shareable image of a newly captured kingdom (canvas-rendered map snapshot) for social sharing.
- **Ghost replay**: animate the path the attacker took to capture a territory.
- **Territory decay**: after N days without a re-run, territories become vulnerable (50% capture discount to invaders).

---

## License

MIT — see `LICENSE` (or feel free to use this as a starting point for your
own GPS game).
