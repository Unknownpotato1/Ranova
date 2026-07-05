"use client";

import { useEffect, useState, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Crown, Flame, MapPin, Activity, LogOut, RefreshCw, Trophy, Calendar, AlertTriangle } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { ownerColor } from "@/components/ranova/MapCanvas";
import type { Run, Territory } from "@/lib/types";

interface ProfileData {
  user: ReturnType<typeof useAppStore.getState>["currentUser"];
  territories: Territory[];
  runs: Run[];
}

export function Profile() {
  const currentUser = useAppStore((s) => s.currentUser);
  const setCurrentUser = useAppStore((s) => s.setCurrentUser);
  const showToast = useAppStore((s) => s.showToast);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const units = useAppStore((s) => s.units);
  const setUnits = useAppStore((s) => s.setUnits);
  const [data, setData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const [uRes, tRes, rRes] = await Promise.all([
        fetch(`/api/users?id=${currentUser.id}`).then((r) => r.json()),
        fetch(`/api/territories?north=90&south=-90&east=180&west=-180`).then((r) => r.json()),
        fetch(`/api/runs?userId=${currentUser.id}`).then((r) => r.json()),
      ]);
      const user = uRes?.ok ? uRes.user : currentUser;
      const allTerritories: Territory[] = tRes?.ok ? tRes.territories : [];
      const territories = allTerritories.filter((t) => t.ownerId === currentUser.id);
      const runs: Run[] = rRes?.ok ? rRes.runs : [];
      setData({ user, territories, runs });
      // NOTE: do NOT call setCurrentUser here — that would change the
      // currentUser reference, retrigger this effect, and cause an
      // infinite refresh loop. The global store gets refreshed by the
      // caller (page.tsx) after a successful capture.
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleSignOut = () => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("ranova:session:userId");
      window.localStorage.removeItem("ranova:session:email");
      window.localStorage.removeItem("ranova:session:displayName");
    }
    setCurrentUser(null);
    showToast("Signed out.", "default");
  };

  const fmtArea = (km2: number) => {
    if (units === "mi") return `${(km2 / 2.58999).toFixed(3)} mi²`;
    if (km2 < 0.01) return `${(km2 * 1_000_000).toFixed(0)} m²`;
    return `${km2.toFixed(4)} km²`;
  };
  const fmtDistance = (km: number) => units === "mi" ? `${(km / 1.60934).toFixed(2)} mi` : `${km.toFixed(2)} km`;
  const fmtDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  if (!currentUser) return null;
  if (loading || !data) {
    return <div className="p-4 text-muted-foreground text-sm">Loading profile…</div>;
  }

  const { user, territories, runs } = data;
  const totalRuns = runs.length;
  const totalDistanceKm = runs.reduce((s, r) => s + r.distanceKm, 0);
  const flaggedRuns = runs.filter((r) => r.flaggedSuspicious).length;

  // Badges
  const badges: Array<{ id: string; name: string; icon: string; earned: boolean; description: string }> = [
    { id: "first_run", name: "First Steps", icon: "👟", earned: totalRuns >= 1, description: "Complete your first run" },
    { id: "first_capture", name: "Landowner", icon: "🏰", earned: territories.length >= 1, description: "Capture your first territory" },
    { id: "ten_runs", name: "Marathoner", icon: "🏃", earned: totalRuns >= 10, description: "Complete 10 runs" },
    { id: "streak_7", name: "Week Warrior", icon: "🔥", earned: user.longestStreak >= 7, description: "7-day streak" },
    { id: "streak_30", name: "Unbreakable", icon: "💎", earned: user.longestStreak >= 30, description: "30-day streak" },
    { id: "big_kingdom", name: "Kingdom Builder", icon: "👑", earned: user.totalAreaKm2 >= 0.5, description: "Own 0.5 km² of land" },
    { id: "flagged", name: "Cheat Flagged", icon: "⚠️", earned: flaggedRuns > 0, description: "Had a run flagged as suspicious" },
  ];
  const earnedBadges = badges.filter((b) => b.earned);

  return (
    <div className="space-y-4">
      {/* Profile header */}
      <Card className="p-4">
        <div className="flex items-center gap-4">
          <Avatar className="h-16 w-16 border-4" style={{ backgroundColor: ownerColor(user.id, 0.6) }}>
            <AvatarFallback className="text-white text-2xl font-bold">
              {user.displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-bold truncate">{user.displayName}</h2>
            <p className="text-sm text-muted-foreground truncate">{user.email}</p>
            <div className="flex flex-wrap gap-1 mt-1">
              <Badge variant="outline" className="bg-emerald-50 border-emerald-300 text-emerald-800">
                <Crown className="mr-1 h-3 w-3" /> {fmtArea(user.totalAreaKm2)}
              </Badge>
              {user.currentStreak > 0 && (
                <Badge variant="outline" className="bg-orange-50 border-orange-300 text-orange-800">
                  <Flame className="mr-1 h-3 w-3" /> {user.currentStreak}d streak
                </Badge>
              )}
            </div>
          </div>
        </div>
        <div className="flex gap-2 mt-4">
          <Button size="sm" variant="outline" onClick={refresh} className="flex-1">
            <RefreshCw className="mr-2 h-3 w-3" /> Refresh
          </Button>
          <Button size="sm" variant="outline" onClick={handleSignOut}>
            <LogOut className="mr-2 h-3 w-3" /> Sign out
          </Button>
        </div>
      </Card>

      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4">
          <div className="flex items-center text-muted-foreground text-xs">
            <MapPin className="h-4 w-4 mr-1" /> Territories
          </div>
          <div className="font-mono text-2xl font-bold mt-1">{territories.length}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center text-muted-foreground text-xs">
            <Activity className="h-4 w-4 mr-1" /> Total Runs
          </div>
          <div className="font-mono text-2xl font-bold mt-1">{totalRuns}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center text-muted-foreground text-xs">
            <Trophy className="h-4 w-4 mr-1" /> Total Distance
          </div>
          <div className="font-mono text-2xl font-bold mt-1">{fmtDistance(totalDistanceKm)}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center text-muted-foreground text-xs">
            <Flame className="h-4 w-4 mr-1" /> Best Streak
          </div>
          <div className="font-mono text-2xl font-bold mt-1">{user.longestStreak}d</div>
        </Card>
      </div>

      {/* Settings */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold mb-2">Settings</h3>
        <div className="flex items-center justify-between">
          <span className="text-sm">Distance units</span>
          <div className="inline-flex rounded-md border border-slate-300 overflow-hidden">
            <button
              type="button"
              onClick={() => setUnits("km")}
              className={`px-3 py-1 text-xs ${units === "km" ? "bg-emerald-600 text-white" : "bg-white"}`}
            >km</button>
            <button
              type="button"
              onClick={() => setUnits("mi")}
              className={`px-3 py-1 text-xs ${units === "mi" ? "bg-emerald-600 text-white" : "bg-white"}`}
            >mi</button>
          </div>
        </div>
      </Card>

      {/* Badges */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold mb-3">Badges ({earnedBadges.length}/{badges.length})</h3>
        <div className="grid grid-cols-4 gap-2">
          {badges.map((b) => (
            <div
              key={b.id}
              className={`flex flex-col items-center text-center p-2 rounded-lg ${
                b.earned ? "bg-white border border-emerald-200" : "bg-slate-50 border border-slate-100 opacity-50"
              }`}
              title={b.description}
            >
              <div className="text-2xl">{b.icon}</div>
              <div className="text-[10px] mt-1 font-medium leading-tight">{b.name}</div>
            </div>
          ))}
        </div>
      </Card>

      {/* My territories */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
          <Crown className="h-4 w-4" /> My Kingdom ({territories.length})
        </h3>
        {territories.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2">No territory yet. Start a run and capture your first kingdom!</p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {territories.map((t) => (
              <div key={t.id} className="flex items-center gap-3 p-2 rounded-lg border border-slate-100">
                <div className="h-3 w-3 rounded-sm" style={{ backgroundColor: ownerColor(t.ownerId, 0.9) }} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{fmtArea(t.areaKm2)}</div>
                  <div className="text-xs text-muted-foreground">
                    captured {new Date(t.capturedAt).toLocaleDateString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Run history */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
          <Calendar className="h-4 w-4" /> Recent Runs
        </h3>
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2">No runs yet. Go for a run!</p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {runs.slice(0, 15).map((r) => (
              <div
                key={r.id}
                className={`flex items-center gap-3 p-2 rounded-lg border ${
                  r.flaggedSuspicious ? "border-amber-200 bg-amber-50" : "border-slate-100"
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">
                    {fmtDistance(r.distanceKm)} · {fmtDuration(r.durationSec)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(r.startedAt).toLocaleString()}
                    {r.closedLoop && <span className="ml-1">· ✓ closed loop</span>}
                  </div>
                  {r.flaggedSuspicious && (
                    <div className="text-xs text-amber-700 flex items-center mt-0.5">
                      <AlertTriangle className="h-3 w-3 mr-1" /> {r.flaggedReason}
                    </div>
                  )}
                </div>
                {r.resultingTerritoryId && (
                  <Badge variant="outline" className="bg-emerald-50 border-emerald-300 text-emerald-700 text-[10px]">
                    +land
                  </Badge>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
