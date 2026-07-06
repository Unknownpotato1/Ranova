"use client";

import { Map, Trophy, User, Bell } from "lucide-react";
import { useAppStore } from "@/lib/store";
import type { ViewTab } from "@/lib/store";
import { useEffect, useState } from "react";

const TABS: Array<{ id: ViewTab; label: string; icon: React.ReactNode }> = [
  { id: "map", label: "Map", icon: <Map className="h-5 w-5" /> },
  { id: "leaderboard", label: "Ranks", icon: <Trophy className="h-5 w-5" /> },
  { id: "notifications", label: "Alerts", icon: <Bell className="h-5 w-5" /> },
  { id: "profile", label: "Profile", icon: <User className="h-5 w-5" /> },
];

export function BottomNav() {
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const currentUser = useAppStore((s) => s.currentUser);
  const [unread, setUnread] = useState(0);

  // Poll for unread notifications
  useEffect(() => {
    if (!currentUser) return;
    const tick = async () => {
      try {
        const r = await fetch(`/api/notifications?userId=${currentUser.id}`);
        const d = await r.json();
        if (d?.ok) {
          setUnread((d.notifications ?? []).filter((n: { read: boolean }) => !n.read).length);
        }
      } catch {}
    };
    tick();
    const id = setInterval(tick, 20000);
    return () => clearInterval(id);
  }, [currentUser]);

  return (
    <nav className="flex-shrink-0 border-t border-slate-200 bg-white/95 backdrop-blur safe-bottom">
      <div className="mx-auto max-w-2xl grid grid-cols-4">
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-2.5 px-1 relative ${
                active ? "text-emerald-600" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <div className="relative">
                {t.icon}
                {t.id === "notifications" && unread > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-medium">{t.label}</span>
              {active && <div className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-b-full bg-emerald-600" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
