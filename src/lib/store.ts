"use client";

import { create } from "zustand";
import type { User, Territory, AppNotification, Run } from "@/lib/types";

export type ViewTab = "map" | "leaderboard" | "profile" | "runs" | "notifications";

interface AppState {
  // Auth
  currentUser: User | null;
  setCurrentUser: (u: User | null) => void;

  // Navigation
  activeTab: ViewTab;
  setActiveTab: (t: ViewTab) => void;

  // Map state
  userLocation: { lat: number; lng: number; accuracy: number } | null;
  setUserLocation: (loc: { lat: number; lng: number; accuracy: number } | null) => void;

  visibleTerritories: Territory[];
  setVisibleTerritories: (t: Territory[]) => void;

  selectedTerritoryId: string | null;
  setSelectedTerritoryId: (id: string | null) => void;

  // Run tracking
  activeRunPath: Array<{ lat: number; lng: number; timestamp: number; accuracy: number }>;
  isTracking: boolean;
  runStartedAt: number | null;
  startRun: (startPoint: { lat: number; lng: number; timestamp: number; accuracy: number }) => void;
  appendRunPoint: (point: { lat: number; lng: number; timestamp: number; accuracy: number }) => void;
  stopRun: () => void;
  resetRun: () => void;
  lastCompletedRun: Run | null;
  setLastCompletedRun: (r: Run | null) => void;

  // Notifications
  notifications: AppNotification[];
  setNotifications: (n: AppNotification[]) => void;
  addNotification: (n: AppNotification) => void;

  // Settings
  units: "km" | "mi";
  setUnits: (u: "km" | "mi") => void;
  theme: "light" | "dark";
  setTheme: (t: "light" | "dark") => void;

  // Toasts (lightweight, no toast lib needed)
  toast: { id: number; message: string; variant: "default" | "success" | "error" } | null;
  showToast: (message: string, variant?: "default" | "success" | "error") => void;
  clearToast: () => void;
}

let toastId = 0;

export const useAppStore = create<AppState>((set) => ({
  currentUser: null,
  setCurrentUser: (u) => set({ currentUser: u }),

  activeTab: "map",
  setActiveTab: (t) => set({ activeTab: t }),

  userLocation: null,
  setUserLocation: (loc) => set({ userLocation: loc }),

  visibleTerritories: [],
  setVisibleTerritories: (t) => set({ visibleTerritories: t }),

  selectedTerritoryId: null,
  setSelectedTerritoryId: (id) => set({ selectedTerritoryId: id }),

  activeRunPath: [],
  isTracking: false,
  runStartedAt: null,
  startRun: (startPoint) =>
    set({
      activeRunPath: [startPoint],
      isTracking: true,
      runStartedAt: startPoint.timestamp,
      lastCompletedRun: null,
    }),
  appendRunPoint: (point) =>
    set((s) => ({ activeRunPath: [...s.activeRunPath, point] })),
  stopRun: () => set({ isTracking: false }),
  resetRun: () => set({ activeRunPath: [], isTracking: false, runStartedAt: null }),
  lastCompletedRun: null,
  setLastCompletedRun: (r) => set({ lastCompletedRun: r }),

  notifications: [],
  setNotifications: (n) => set({ notifications: n }),
  addNotification: (n) => set((s) => ({ notifications: [n, ...s.notifications] })),

  units: "km",
  setUnits: (u) => set({ units: u }),
  theme: "light",
  setTheme: (t) => set({ theme: t }),

  toast: null,
  showToast: (message, variant = "default") => {
    toastId += 1;
    set({ toast: { id: toastId, message, variant } });
    setTimeout(() => set({ toast: null }), 3500);
  },
  clearToast: () => set({ toast: null }),
}));
