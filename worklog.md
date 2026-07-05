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

---
Task ID: 2
Agent: main (Super Z)
Task: Replace the canvas-based MapCanvas component with a real Google Maps implementation using @react-google-maps/api, preserving all existing functionality and data flow.

Work Log:
- Installed `@react-google-maps/api` (v2.20.8).
- Extracted `ownerColor` and `ownerStroke` from `MapCanvas.tsx` into a new shared `src/lib/colors.ts` so they can be used by the new GoogleMap-based renderer AND by Leaderboard/Profile/CaptureResultDialog/MapView without depending on the map component.
- Updated all imports in `Leaderboard.tsx`, `Profile.tsx`, `CaptureResultDialog.tsx` to point at `@/lib/colors` instead of `@/components/ranova/MapCanvas`. (`MapView.tsx` still imports `ownerColor`/`ownerStroke` from `@/lib/colors` too — its only MapCanvas import is now the `MapCanvas` component itself and the `MapCanvasHandle` type.)
- Built `src/components/ranova/GoogleMapsProvider.tsx`:
  - Loads the Google Maps JS API once via `useJsApiLoader` from `@react-google-maps/api` (libraries: `geometry`).
  - Reads `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` from env. When empty/whitespace, `status === "missing-key"` and the loader is fed a placeholder key (skipping any real network attempt).
  - Provides a `useGoogleMaps()` hook returning `{ status, isReady, isMissingKey, errorMessage }`.
  - Provides a `useMapsFallback()` hook that returns the appropriate fallback UI (loading spinner, missing-key amber card with Console link, error red card with Console link).
  - Adds a runtime-error watcher that intercepts `console.error` (catches Google's `InvalidKeyMapError` and similar messages) AND a MutationObserver on `document.body` (catches Google's injected `.gm-err-container` div). Either signal flips `status` to `runtime-error` so the map area swaps to our friendly fallback instead of showing Google's cryptic "Oops! Something went wrong." overlay.
- Built `src/components/ranova/MapsErrorBoundary.tsx` — a class error boundary that wraps the `<GoogleMap>` so any in-render throw (e.g. invalid key during map construction) only takes down the map area, not the whole app.
- Rewrote `src/components/ranova/MapCanvas.tsx` to use Google Maps instead of canvas:
  - Same `forwardRef<MapCanvasHandle, MapCanvasProps>` API contract preserved (`panTo`, `fitBounds`, `getZoom`, `setZoom`).
  - Same props: `center`, `zoom`, `userLocation`, `territories`, `activeRunPath`, `loopClosed`, `selectedTerritoryId`, `onTerritoryClick`, `onMapClick`, `className`, `showUserControls`.
  - Added new optional prop: `onViewportChanged?(bbox)` — fires when the map's `onIdle` event runs (debounced 500ms internally) so MapView can re-query territories within the visible bounds.
  - Uses `<GoogleMap>` with `disableDefaultUI: true`, `clickableIcons: false`, `gestureHandling: "greedy"` for natural mobile touch.
  - Renders each territory as a `<Polygon>` overlay (one per ring; MultiPolygon territories get multiple `<Polygon>`s with the same options). Color-coded via `ownerColor(ownerId, 0.4)` for fill and `ownerStroke(ownerId)` for stroke. Selected territory gets a thicker stroke (3px vs 1.5px) and a higher zIndex.
  - Renders the live run path as a `<Polyline>` (red, 5px) while in progress; when `loopClosed` becomes true, swaps to a green `<Polygon>` preview.
  - Start-of-run and current-position markers via `<Marker>` with `SymbolPath.CIRCLE` icons.
  - User location marker with a `google.maps.Circle` accuracy overlay (created imperatively in a child component).
  - Clicking a territory opens a `<InfoWindow>` with owner name, area, capture date, last-defended date — same info as the old canvas tooltip, now using Google Maps' native InfoWindow component.
  - Custom zoom-in / zoom-out buttons overlaid top-right (HTML buttons calling `map.setZoom`).
  - Wraps `<GoogleMap>` in `<MapsErrorBoundary>` and the whole component falls back to `useMapsFallback()` when status is `loading`/`missing-key`/`error`/`runtime-error`.
- Updated `src/components/ranova/MapView.tsx`:
  - Removed the old geolocation-based territory polling (which fetched a 5km bbox around the user every 20s).
  - Wired `onViewportChanged={handleViewportChanged}` to `<MapCanvas>` — Google Maps fires `onIdle` after pan/zoom, MapCanvas debounces 500ms, MapView fetches `/api/territories?north=&south=&east=&west=` with the current map bounds, and dedupes identical bboxes so tiny movements don't re-fetch.
  - Kept the demo-seeding flow: still seeds 5 AI players with territories near the first GPS fix, then pings the map to re-emit its viewport (which loads the freshly-seeded territories via the new viewport-based loader).
  - Kept the overlay controls (Recenter, Fit my territories, Toggle legend) — they still call the imperative ref methods (`panTo`, `setZoom`, `fitBounds`).
  - Kept the selected-territory info card (in addition to the new Google Maps InfoWindow) for a persistent detail view.
  - Kept the iOS PWA foreground warning banner.
- Updated `src/app/page.tsx` to wrap the whole app in `<GoogleMapsProvider>` so the API loads once for the entire app (not per-map-instance).
- Updated `.env.example` to mark `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` as REQUIRED for the map, with step-by-step instructions for getting a key from Google Cloud Console (enable Maps JavaScript API, create credentials, restrict to domain + localhost).
- Updated `README.md`:
  - Tech Stack table: Maps row now reads "Google Maps JavaScript API via `@react-google-maps/api`. API key required. Missing key shows a clear in-app message."
  - Quickstart: removed "optional" language; the Google Maps API key is now step 2 of the setup.
  - Replaced the old "Map Provider" section (which described swapping canvas → Google Maps) with a new section describing how the Google Maps integration works: getting a key, what's rendered on the map (territories as Polygon overlays, live path as Polyline, closed-loop preview, user location with accuracy circle, InfoWindows), viewport-based loading via `onIdle` + 500ms debounce, and custom overlay controls calling the imperative API.
  - Updated the file tree in the Architecture section to include `GoogleMapsProvider.tsx`, `MapsErrorBoundary.tsx`, `lib/colors.ts`, and updated the `MapCanvas.tsx` description to "GoogleMap-based renderer (Polygon, Polyline, InfoWindow)".
- Deleted the canvas-specific projection utilities (`lngToX`, `latToY`, `xToLng`, `yToLat`, the Web Mercator math, the custom `draw` loop, the ResizeObserver, the pointer-event handlers, the manual grid renderer) — they were all internal to the old `MapCanvas.tsx` and the new GoogleMap-based version doesn't need any of them. The `ownerColor`/`ownerStroke` exports are preserved (now in `lib/colors.ts`) so no other file needed to change behavior.
- Verified end-to-end:
  - **Missing-key state**: when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is empty, the map area shows an amber "Google Maps API key missing" card with a link to Google Cloud Console. The rest of the app (Leaderboard, Profile, Notifications, Run Tracker panel) still works.
  - **Invalid-key state**: with a fake/typo'd key, Google throws `InvalidKeyMapError` → our runtime-error watcher catches it (via both console.error interception AND the `.gm-err-container` MutationObserver) → the map area swaps to a red "Map failed to load" card with instructions, instead of showing Google's cryptic "Oops! Something went wrong." overlay.
  - **Leaderboard, Profile, Notifications tabs**: still work without an API key. Verified the seeded demo AI players render in the leaderboard with their area totals.
  - **Capture flow**: ran `bun run scripts/test-capture.ts` — a new user successfully captured a 500m square loop (gained 0.25 km², streak set to 1). Then ran `bun run scripts/test-conflict.ts` — a second runner captured an overlapping loop and correctly stole land from BOTH existing territories (Alice and Bob) in one capture, with notifications generated for both losers. Conflict resolution, anti-cheat, and streak logic all unchanged.
- All 43 unit tests still pass (geometry: 23, capture: 20). ESLint: 0 errors, 0 warnings.

Stage Summary:
- MapCanvas is now a Google Maps-based renderer using `<GoogleMap>`, `<Polygon>`, `<Polyline>`, `<InfoWindow>`, `<Marker>`. The same `MapCanvasHandle` imperative API (`panTo`, `fitBounds`, `setZoom`, `getZoom`) and the same props contract are preserved, so MapView didn't need structural changes.
- Viewport-based territory loading is now triggered by Google Maps' `onIdle` event (debounced 500ms, deduped by bbox) instead of the old 20-second geolocation-polling loop. This is more efficient — queries only happen when the user actually pans/zooms.
- Three map-failure modes are handled gracefully with clear in-app messages: missing key (amber), script-load error (red), runtime error / invalid key (red, with both console.error and DOM mutation detection).
- Backend (API routes, capture logic, anti-cheat, streak, conflict resolution) is completely untouched — verified by re-running the same test scripts that passed before the swap. All 43 unit tests still pass.
- `.env.example` and README updated to reflect that `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is now required for the map (other env vars unchanged).
- To get a real Google Maps map rendering, the user just needs to set `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` in `.env.local` to a valid key from Google Cloud Console (enable Maps JavaScript API, restrict to their domain + localhost).
