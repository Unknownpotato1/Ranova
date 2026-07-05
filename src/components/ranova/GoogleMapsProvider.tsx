"use client";

import { useContext, createContext, useEffect, useState, type ReactNode } from "react";
import { useJsApiLoader } from "@react-google-maps/api";

/**
 * Google Maps API loader context.
 *
 * Loads the Google Maps JavaScript API exactly once for the whole app.
 * Surfaces three failure modes:
 *   1. **missing-key** — NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is empty/whitespace.
 *   2. **error** — useJsApiLoader's loadError fired (network/script load fail).
 *   3. **runtime-error** — the script loaded OK, but Google rejected the
 *      key (or hit another runtime issue) when the map initialized. The
 *      Google Maps JS API doesn't surface this as a thrown error — it
 *      logs to console.error and injects a `.gm-err-container` overlay
 *      into the map div. We watch for both signals.
 */

export type MapsLoadStatus =
  | "idle"
  | "loading"
  | "loaded"
  | "error"
  | "missing-key"
  | "runtime-error";

interface MapsContextValue {
  status: MapsLoadStatus;
  /** True when the API is loaded and ready to render maps. */
  isReady: boolean;
  /** True when no API key is configured at build time. */
  isMissingKey: boolean;
  /** Human-readable explanation for the current status, suitable for UI. */
  errorMessage?: string;
}

const MapsContext = createContext<MapsContextValue>({
  status: "idle",
  isReady: false,
  isMissingKey: false,
});

const LIBRARIES: ("geometry" | "drawing" | "places" | "visualization")[] = ["geometry"];

export function GoogleMapsProvider({ children }: { children: ReactNode }) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
  const isMissingKey = !apiKey || apiKey.trim().length === 0;

  const { isLoaded, loadError } = useJsApiLoader({
    id: "google-map-script",
    googleMapsApiKey: isMissingKey ? "missing" : apiKey,
    libraries: LIBRARIES,
    language: "en",
  });

  // ----- Runtime error watcher -----
  // The Google Maps API logs "InvalidKeyMapError" and similar to console.error
  // when the script loads OK but the key is bad. We intercept console.error
  // as early as possible (on mount, not after isLoaded) so we catch the
  // error even if it fires during the very first map construction.
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  useEffect(() => {
    if (isMissingKey) return;
    const originalConsoleError = console.error;
    const check = (msg: string) => {
      const lower = String(msg).toLowerCase();
      if (
        lower.includes("invalidkeymaperror") ||
        lower.includes("invalidkey") ||
        lower.includes("api key") ||
        lower.includes("api_key") ||
        lower.includes("referernotallowedmaperror") ||
        lower.includes("api not activated") ||
        lower.includes("apis not activated") ||
        lower.includes("billing") ||
        lower.includes("quota") ||
        lower.includes("google maps javascript api error")
      ) {
        setRuntimeError(
          "Google Maps rejected the API key. This is usually caused by an invalid key, an unactivated Maps JavaScript API, missing billing account, or a key restriction that doesn't include this domain. See the browser console for the exact error code.",
        );
      }
    };
    console.error = (...args: unknown[]) => {
      try {
        for (const a of args) {
          if (typeof a === "string") check(a);
          else if (a && typeof a === "object" && "message" in a) {
            check(String((a as { message: unknown }).message));
          }
        }
      } catch {
        // ignore — never let the wrapper itself throw
      }
      originalConsoleError.apply(console, args as unknown[]);
    };

    // Also poll for Google's injected error overlay (.gm-err-container) —
    // this is the "Oops! Something went wrong." div Google inserts.
    const observer = new MutationObserver(() => {
      const errEl = document.querySelector(".gm-err-container");
      if (errEl && (errEl.textContent ?? "").length > 0) {
        setRuntimeError(
          "Google Maps failed to render. Check that your API key is valid, has Maps JavaScript API enabled, and is allowed for this domain.",
        );
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      console.error = originalConsoleError;
      observer.disconnect();
    };
  }, [isMissingKey]);

  let status: MapsLoadStatus = "idle";
  let errorMessage: string | undefined;
  if (isMissingKey) {
    status = "missing-key";
    errorMessage =
      "Google Maps API key is not configured. Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY in your environment to enable the map.";
  } else if (loadError) {
    status = "error";
    errorMessage = loadError.message ?? "Failed to load Google Maps.";
  } else if (runtimeError) {
    status = "runtime-error";
    errorMessage = runtimeError;
  } else if (isLoaded) {
    status = "loaded";
  } else {
    status = "loading";
  }

  const value: MapsContextValue = {
    status,
    isReady: status === "loaded",
    isMissingKey,
    errorMessage,
  };

  return <MapsContext.Provider value={value}>{children}</MapsContext.Provider>;
}

export function useGoogleMaps(): MapsContextValue {
  return useContext(MapsContext);
}

/**
 * Convenience hook for components that want to render a banner / fallback
 * when the map can't be shown. Returns `null` when the map is ready, or a
 * <div> with an appropriate message otherwise.
 */
export function useMapsFallback(): ReactNode | null {
  const { status, errorMessage, isMissingKey } = useGoogleMaps();
  if (status === "loaded") return null;
  return (
    <div className="flex flex-col items-center justify-center h-full w-full bg-slate-50 p-6 text-center">
      <div className="max-w-sm space-y-3">
        {status === "loading" && (
          <>
            <div className="mx-auto h-10 w-10 rounded-full border-4 border-emerald-600 border-t-transparent animate-spin" />
            <p className="text-sm font-medium text-slate-700">Loading Google Maps…</p>
          </>
        )}
        {(status === "error" || status === "runtime-error") && (
          <>
            <div className="mx-auto h-10 w-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center text-xl">!</div>
            <p className="text-sm font-semibold text-red-700">Map failed to load</p>
            <p className="text-xs text-slate-600">{errorMessage}</p>
            <p className="text-xs text-slate-500">
              Need a key? Get one at{" "}
              <a
                href="https://console.cloud.google.com/google/maps-apis/credentials"
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 underline"
              >
                Google Cloud Console
              </a>{" "}
              — enable <strong>Maps JavaScript API</strong>, create credentials, and restrict the key to your domain.
            </p>
          </>
        )}
        {isMissingKey && (
          <>
            <div className="mx-auto h-10 w-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center text-xl">⚠</div>
            <p className="text-sm font-semibold text-amber-800">Google Maps API key missing</p>
            <p className="text-xs text-slate-600">
              Set <code className="bg-slate-200 px-1 py-0.5 rounded text-[11px]">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> in your environment to enable the map. Get a key from{" "}
              <a
                href="https://console.cloud.google.com/google/maps-apis/credentials"
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 underline"
              >
                Google Cloud Console
              </a>{" "}
              — enable <strong>Maps JavaScript API</strong>, create credentials, and restrict the key to your domain.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
