"use client";

import { useEffect, useState, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Crown, Trophy, Medal } from "lucide-react";
import type { User } from "@/lib/types";
import { ownerColor } from "@/components/ranova/MapCanvas";
import { useAppStore } from "@/lib/store";

export function Leaderboard() {
  const currentUser = useAppStore((s) => s.currentUser);
  const units = useAppStore((s) => s.units);
  const [entries, setEntries] = useState<Array<User & { rank: number }>>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/leaderboard");
      const data = await res.json();
      if (data?.ok) {
        setEntries(data.leaderboard ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30000);
    return () => clearInterval(id);
  }, [refresh]);

  const fmtArea = (km2: number) => {
    if (units === "mi") return `${(km2 / 2.58999).toFixed(3)} mi²`;
    if (km2 < 0.01) return `${(km2 * 1_000_000).toFixed(0)} m²`;
    return `${km2.toFixed(4)} km²`;
  };

  if (loading) {
    return <div className="p-4 text-muted-foreground text-sm">Loading leaderboard…</div>;
  }

  if (entries.length === 0) {
    return (
      <Card className="p-6 text-center">
        <Trophy className="mx-auto h-10 w-10 text-muted-foreground" />
        <p className="mt-2 font-medium">No runners yet</p>
        <p className="text-sm text-muted-foreground">Be the first to claim territory!</p>
      </Card>
    );
  }

  const top3 = entries.slice(0, 3);
  const rest = entries.slice(3, 50);

  return (
    <div className="space-y-4">
      {top3.length > 0 && (
        <Card className="p-4">
          <h3 className="text-sm font-semibold text-muted-foreground mb-3 flex items-center gap-2">
            <Trophy className="h-4 w-4" /> Top Runners
          </h3>
          <div className="grid grid-cols-3 gap-2">
            {top3.map((e, i) => (
              <div
                key={e.id}
                className={`flex flex-col items-center gap-1 p-3 rounded-lg text-center ${
                  i === 0 ? "bg-amber-50 border border-amber-200" :
                  i === 1 ? "bg-slate-50 border border-slate-200" :
                  "bg-orange-50 border border-orange-200"
                }`}
              >
                <div className="text-2xl">
                  {i === 0 ? <Crown className="h-6 w-6 text-amber-500" /> :
                   i === 1 ? <Medal className="h-6 w-6 text-slate-400" /> :
                   <Medal className="h-6 w-6 text-orange-400" />}
                </div>
                <Avatar className="h-10 w-10 border-2" style={{ backgroundColor: ownerColor(e.id, 0.6) }}>
                  <AvatarFallback className="text-white font-bold text-sm">
                    {e.displayName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="text-xs font-semibold truncate w-full">{e.displayName}</div>
                <div className="text-xs text-muted-foreground">{fmtArea(e.totalAreaKm2)}</div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="divide-y">
          {rest.map((e) => {
            const isMe = currentUser?.id === e.id;
            return (
              <div
                key={e.id}
                className={`flex items-center gap-3 p-3 ${isMe ? "bg-emerald-50" : ""}`}
              >
                <div className="w-8 text-center font-mono text-sm text-muted-foreground">#{e.rank}</div>
                <Avatar className="h-8 w-8" style={{ backgroundColor: ownerColor(e.id, 0.6) }}>
                  <AvatarFallback className="text-white font-bold text-xs">
                    {e.displayName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-sm truncate flex items-center gap-2">
                    {e.displayName}
                    {isMe && <Badge variant="outline" className="text-[10px] py-0 px-1 bg-emerald-100 border-emerald-300 text-emerald-800">you</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {e.currentStreak > 0 && <span>🔥 {e.currentStreak}d streak · </span>}
                    {fmtArea(e.totalAreaKm2)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
