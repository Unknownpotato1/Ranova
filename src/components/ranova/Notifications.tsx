"use client";

import { useEffect, useState, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Bell, Crown, Flame, AlertCircle, CheckCircle2, Trophy } from "lucide-react";
import type { AppNotification } from "@/lib/types";
import { useAppStore } from "@/lib/store";

export function Notifications() {
  const currentUser = useAppStore((s) => s.currentUser);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await fetch(`/api/notifications?userId=${currentUser.id}`);
      const data = await res.json();
      if (data?.ok) {
        setItems(data.notifications ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 15000);
    return () => clearInterval(id);
  }, [refresh]);

  const markAllRead = async () => {
    if (!currentUser) return;
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "markAllRead", userId: currentUser.id }),
    });
    refresh();
  };

  if (loading) return <div className="p-4 text-muted-foreground text-sm">Loading…</div>;
  if (items.length === 0) {
    return (
      <Card className="p-6 text-center">
        <Bell className="mx-auto h-10 w-10 text-muted-foreground" />
        <p className="mt-2 font-medium">No notifications</p>
        <p className="text-sm text-muted-foreground">When other runners invade your kingdom, you'll see it here.</p>
      </Card>
    );
  }

  const unread = items.filter((n) => !n.read).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {unread > 0 ? `${unread} unread` : "All caught up"}
        </p>
        {unread > 0 && (
          <Button size="sm" variant="ghost" onClick={markAllRead}>Mark all read</Button>
        )}
      </div>
      <div className="space-y-2">
        {items.map((n) => (
          <Card
            key={n.id}
            className={`p-3 ${n.read ? "opacity-70" : "border-emerald-200 bg-emerald-50/50"}`}
          >
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 mt-0.5">
                {n.type === "territory_lost" && <AlertCircle className="h-5 w-5 text-red-500" />}
                {n.type === "territory_captured" && <Crown className="h-5 w-5 text-emerald-600" />}
                {n.type === "streak_broken" && <Flame className="h-5 w-5 text-orange-500" />}
                {n.type === "streak_reminder" && <Flame className="h-5 w-5 text-orange-500" />}
                {n.type === "defense_reminder" && <AlertCircle className="h-5 w-5 text-amber-500" />}
                {n.type === "weekly_recap" && <Trophy className="h-5 w-5 text-purple-500" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium text-sm">{n.title}</div>
                <div className="text-sm text-muted-foreground">{n.body}</div>
                <div className="text-xs text-muted-foreground mt-1">
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>
              {!n.read && <CheckCircle2 className="h-4 w-4 text-emerald-500 flex-shrink-0 mt-0.5" />}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
