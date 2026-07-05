# Ranova Build Worklog

---
Task ID: 1
Agent: main (Super Z)
Task: Build "Ranova" — a GPS-based territory-capture running PWA (Next.js 16 + Firebase-ready + Turf.js geometry + PWA)

Work Log:
- Initialized the Next.js 16 project via the `fullstack-dev` skill (already-scaffolded workspace).
- Installed dependencies: `@turf/turf`, `geofire-common`, `@types/geojson`.
- Built core domain types in `src/lib/types.ts` (User, Territory, Run, AppNotification, CaptureConfig with `DEFAULT_CAPTURE_CONFIG`).
- Built geometry module in `src/lib/geo/geometry.ts`: haversine distance, path distance, loop-closure detection (25m radius / 400m min / 0.005 km² min area), Douglas-Peucker simplification, `buildPolygon`, `polygonAreaKm2`, `polygonCenter`, `bboxIntersect`, `polygonIntersectsBbox`, and boolean ops `polygonsIntersect`, `intersectPolygons`, `unionPolygons`, `subtractPolygons` (returning Polygon or MultiPolygon), `geometryAreaKm2`.
- Built anti-cheat module in `src/lib/geo/anti-cheat.ts`: GPS accuracy filter (<50m), single-step teleport detection (>500m), sustained speed check (>25 km/h), point density check (<8/min), capture cooldown (5 min). Reordered to run teleport detection BEFORE speed check so teleport jumps get a clear "teleport" reason instead of being folded into the speed average.
- Built capture module in `src/lib/geo/capture.ts` — the heart of the game: `processCapture` runs anti-cheat → cooldown → polygon build → area check → for each conflicting territory `O_i`, shrink via `turf.difference` (delete if fully consumed) → attacker's territory becomes `union(existing, loop)` (or a new territory if none existed). Sends `territory_lost` notifications to losers. Also includes `updateStreak` and `todayISO` helpers.
- Built geohash helpers in `src/lib/geo/geohash.ts` for viewport-based territory queries.
- Built data layer in `src/lib/db.ts` with a `DataLayer` interface and `ServerInMemoryDataLayer` implementation (module-level singleton that survives hot reloads and API requests — production swap-in is `FirestoreDataLayer`).
- Built Zustand store in `src/lib/store.ts` for client state (auth, navigation, run tracking, settings, toast).
- Built `useGeolocation` hook in `src/hooks/use-geolocation.ts` (continuous `watchPosition` with permission state tracking).
- Built `MapCanvas` component in `src/components/ranova/MapCanvas.tsx`: self-contained canvas-based Web Mercator map renderer with grid background, pan/zoom (touch + mouse + wheel), territory polygons color-coded per owner, live run path drawing, user location marker, point-in-polygon hit testing, and a forwardRef imperative API (`panTo`, `fitBounds`, `setZoom`). No external API key needed.
- Built `RunTracker` component with live GPS tracking, distance/duration/pace stats, automatic loop-closure detection, and manual capture button.
- Built `MapView` component orchestrating map + territory loading + GPS-based demo data seeding + selected territory info card + iOS PWA foreground warning banner.
- Built `AuthGate` (email-based session + guest mode), `Leaderboard` (top-3 podium + ranked list), `Profile` (stats grid, badges, run history, units toggle), `Notifications` (in-app notification center), `BottomNav` (mobile tab navigation), `CaptureResultDialog` (post-capture modal with stolen-territory breakdown), `Toast`, `InstallPrompt` (PWA install banner).
- Built 7 API routes (the Cloud Function equivalents): `/api/capture` (server-side validation + conflict resolution), `/api/auth/login`, `/api/users`, `/api/territories` (bbox viewport query), `/api/leaderboard`, `/api/runs`, `/api/notifications`, and `/api/seed` (demo AI players + territories for first-run experience).
- Assembled main page in `src/app/page.tsx` as a tabbed SPA (Map / Ranks / Alerts / Profile) with auth gate, service worker registration, capture submission flow, and capture result dialog.
- Updated `src/app/layout.tsx` with PWA metadata (manifest, theme color, Apple web app, viewport-fit cover).
- Added PWA artifacts: `public/manifest.json`, `public/sw.js` (app-shell caching + stale-while-revalidate for static assets + network-first for navigations + never-cache API), `public/icons/icon-192.svg` + `icon-512.svg`.
- Wrote 43 unit tests in `tests/geometry.test.ts` (23 tests) and `tests/capture.test.ts` (20 tests) — covering polygon intersection edge cases, multipolygon output from subtraction, conflict resolution (partial overlap, full consumption, union with existing, multiple defenders), anti-cheat rejection scenarios, streak logic. All 43 tests pass.
- Wrote reference Cloud Function in `functions/src/index.js` (Firebase-deployable equivalent of `/api/capture` — shares `src/lib/geo/capture.ts` as source of truth).
- Wrote Firestore security rules in `firestore/rules.firestore` (clients never write territories directly — enforced via `allow write: if false`) and indexes in `firestore/indexes.firestore`.
- Wrote `.env.example` (Firebase + Google Maps + FCM + tunable thresholds), `vercel.json` (PWA-aware headers), `firebase.json`, and a comprehensive `README.md` covering architecture, capture rule, anti-cheat tuning guide, PWA caveats (iOS background GPS, etc.), and Firebase wiring instructions.
- Fixed two runtime issues found during browser smoke testing:
  - `Leaderboard` was using `e.userId` but API returns User objects with `id` field — fixed by replacing `e.userId` with `e.id` throughout. Also added defensive guard in `hashString` for undefined inputs.
  - `Profile` had an infinite refresh loop because `setCurrentUser(user)` inside `refresh` retriggered the effect — removed the `setCurrentUser` call from the refresh callback.
- Browser smoke test verified:
  - Auth screen renders correctly with email/password fields + "Continue as Guest" button.
  - Map view renders with canvas, zoom controls, legend toggle, recenter, "Fit my territories", and the Start-a-Run panel.
  - Leaderboard renders with top-3 podium + ranked list (5 demo AI players + current user).
  - Profile renders with avatar, stats grid, badges (0/7 earned), settings (km/mi toggle), My Kingdom section, Recent Runs section.
  - Alerts tab renders with empty state.
  - PWA install prompt appears and can be dismissed.
- End-to-end capture test verified the full flow:
  - Created a new user via `/api/auth/login`.
  - Submitted a 500m square synthetic run (81 GPS samples at 4 m/s jog) to `/api/capture`.
  - Server validated anti-cheat (point density 9.7/min ✓, speed 14.4 km/h ✓), built polygon, captured territory.
  - Result: attacker gained 0.2509 km², streak set to 1, territory persisted.
- Conflict resolution test verified:
  - Alice captured a 500m square at SF (gained 0.2509 km²).
  - Bob captured a 500m square offset 200m east (overlapping Alice).
  - Bob gained 0.2509 km² (his full square), and stole 0.1408 km² from Alice.
  - Alice's territory was shrunk from 0.2509 → 0.1101 km².
  - Alice received a `territory_lost` notification: "Bob captured 0.1408 km² of your land."
- Final lint: 0 errors, 0 warnings. All 43 tests pass.

Stage Summary:
- Ranova is fully functional end-to-end: auth → map → run tracking → loop closure → server-side capture with anti-cheat → conflict resolution → notifications → leaderboard → profile. All key flows verified working in the browser.
- Deliverables: full Next.js 16 app, 7 API routes, 43 passing tests, PWA manifest + service worker, Firestore rules + indexes, Cloud Function reference, README with capture-rule + anti-cheat tuning guide, .env.example, vercel.json, firebase.json.
- Production swap-in path is documented: replace `ServerInMemoryDataLayer` with `FirestoreDataLayer` (same interface), replace email-based auth with Firebase Auth, deploy Cloud Functions from `/functions/src/index.js` (shares the same `src/lib/geo/capture.ts` source of truth as the Next.js API route).
- Known limitations: demo uses a server in-memory data layer (resets when the dev server restarts); geolocation in the sandbox browser is denied so live GPS tracking requires running on a real device or granting permissions; FCM push notifications are stubbed (in-app notifications work fully, FCM server key wiring is documented in .env.example).
