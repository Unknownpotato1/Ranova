"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { AuthGate } from "@/components/ranova/AuthGate";
import { BottomNav } from "@/components/ranova/BottomNav";
import { MapView } from "@/components/ranova/MapView";
import { Leaderboard } from "@/components/ranova/Leaderboard";
import { Profile } from "@/components/ranova/Profile";
import { Notifications } from "@/components/ranova/Notifications";
import { Toast } from "@/components/ranova/Toast";
import { InstallPrompt } from "@/components/ranova/InstallPrompt";
import { CaptureResultDialog, type CaptureOutcome } from "@/components/ranova/CaptureResultDialog";
import { GoogleMapsProvider } from "@/components/ranova/GoogleMapsProvider";
import { useAppStore } from "@/lib/store";
import type { GpsPoint, User } from "@/lib/types";

export default function Home() {
  return (
    <GoogleMapsProvider>
      <AuthGate>
        <RanovaApp />
      </AuthGate>
    </GoogleMapsProvider>
  );
}

function RanovaApp() {
  const activeTab = useAppStore((s) => s.activeTab);
  const currentUser = useAppStore((s) => s.currentUser) as User | null;
  const setCurrentUser = useAppStore((s) => s.setCurrentUser);
  const resetRun = useAppStore((s) => s.resetRun);
  const showToast = useAppStore((s) => s.showToast);
  const [outcome, setOutcome] = useState<CaptureOutcome | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const swRegisteredRef = useRef(false);

  // Register service worker for PWA
  useEffect(() => {
    if (swRegisteredRef.current) return;
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    swRegisteredRef.current = true;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // SW registration failures are non-fatal
    });
  }, []);

  // Submit a completed run to the server-side capture endpoint.
  const handleRunComplete = useCallback(async (path: GpsPoint[]) => {
    if (!currentUser) {
      showToast("Not signed in.", "error");
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    resetRun();
    try {
      const res = await fetch("/api/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: currentUser.id, path }),
      });
      const data = await res.json();
      setOutcome(data as CaptureOutcome);

      if (data.ok) {
        // Refresh the current user from the server so streak/area update
        try {
          const uRes = await fetch(`/api/users?id=${currentUser.id}`);
          const uData = await uRes.json();
          if (uData?.ok && uData.user) {
            setCurrentUser(uData.user as User);
          }
        } catch {}
      }
    } catch (err) {
      showToast("Network error during capture: " + (err as Error).message, "error");
    } finally {
      setSubmitting(false);
    }
  }, [currentUser, resetRun, setCurrentUser, showToast, submitting]);

  return (
    <div className="flex flex-col h-screen max-w-2xl mx-auto bg-white relative">
      <header className="flex-shrink-0 bg-emerald-600 text-white px-4 py-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold tracking-tight">Ranova</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {currentUser && (
            <>
              <span className="font-mono">{currentUser.totalAreaKm2 < 0.01 ? `${(currentUser.totalAreaKm2 * 1_000_000).toFixed(0)}m²` : `${currentUser.totalAreaKm2.toFixed(3)}km²`}</span>
              {currentUser.currentStreak > 0 && <span>🔥{currentUser.currentStreak}d</span>}
            </>
          )}
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-hidden">
        {activeTab === "map" && <MapView onRunComplete={handleRunComplete} />}
        {activeTab === "leaderboard" && (
          <div className="h-full overflow-y-auto p-3">
            <Leaderboard />
          </div>
        )}
        {activeTab === "profile" && (
          <div className="h-full overflow-y-auto p-3">
            <Profile />
          </div>
        )}
        {activeTab === "notifications" && (
          <div className="h-full overflow-y-auto p-3">
            <Notifications />
          </div>
        )}
      </main>

      <BottomNav />

      <Toast />
      <InstallPrompt />
      <CaptureResultDialog outcome={outcome} onClose={() => setOutcome(null)} />

      {submitting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-lg p-6 flex items-center gap-3 shadow-xl">
            <div className="h-6 w-6 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin" />
            <span className="font-medium">Processing capture…</span>
          </div>
        </div>
      )}
    </div>
  );
}
