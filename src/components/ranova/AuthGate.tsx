"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { useAppStore } from "@/lib/store";
import { Crown, MapPin, Users, Zap } from "lucide-react";
import type { User } from "@/lib/types";

const SESSION_KEY = "ranova:session:userId";
const SESSION_EMAIL = "ranova:session:email";
const SESSION_NAME = "ranova:session:displayName";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const currentUser = useAppStore((s) => s.currentUser);
  const setCurrentUser = useAppStore((s) => s.setCurrentUser);
  const showToast = useAppStore((s) => s.showToast);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(false);

  // Try to restore session on mount
  useState(() => {
    if (typeof window === "undefined") return;
    const sid = window.localStorage.getItem(SESSION_KEY);
    if (!sid) return;
    fetch(`/api/users?id=${encodeURIComponent(sid)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data?.ok && data.user) {
          setCurrentUser(data.user as User);
        } else {
          // Stale session — clear
          window.localStorage.removeItem(SESSION_KEY);
          window.localStorage.removeItem(SESSION_EMAIL);
          window.localStorage.removeItem(SESSION_NAME);
        }
      })
      .catch(() => {});
  });

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      showToast("Enter your email to continue.", "error");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), displayName: displayName.trim() || undefined }),
      });
      const data = await res.json();
      if (data?.ok && data.user) {
        window.localStorage.setItem(SESSION_KEY, data.user.id);
        window.localStorage.setItem(SESSION_EMAIL, data.user.email ?? "");
        window.localStorage.setItem(SESSION_NAME, data.user.displayName);
        setCurrentUser(data.user as User);
        showToast(`Welcome, ${data.user.displayName}!`, "success");
      } else {
        showToast(data?.error ?? "Login failed", "error");
      }
    } catch (err) {
      showToast("Network error: " + (err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleQuickGuest = async () => {
    const guestEmail = `guest_${Math.random().toString(36).slice(2, 8)}@ranova.guest`;
    setEmail(guestEmail);
    setDisplayName("Guest Runner");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: guestEmail, displayName: "Guest Runner" }),
      });
      const data = await res.json();
      if (data?.ok && data.user) {
        window.localStorage.setItem(SESSION_KEY, data.user.id);
        setCurrentUser(data.user as User);
        showToast("Signed in as Guest Runner", "success");
      }
    } finally {
      setLoading(false);
    }
  };

  if (currentUser) return <>{children}</>;

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-emerald-50 via-white to-cyan-50">
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-6">
          {/* Hero */}
          <div className="text-center space-y-3">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-emerald-600 text-white shadow-lg">
              <Crown className="h-9 w-9" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight">Ranova</h1>
              <p className="text-muted-foreground mt-1">Claim your kingdom, one run at a time.</p>
            </div>
          </div>

          {/* Feature highlights */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <Feature icon={<MapPin className="h-4 w-4" />} label="Track runs" />
            <Feature icon={<Crown className="h-4 w-4" />} label="Capture land" />
            <Feature icon={<Users className="h-4 w-4" />} label="Climb ranks" />
          </div>

          {/* Sign-in card */}
          <Card className="p-6">
            <form onSubmit={handleSignIn} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="name">Display name (optional)</Label>
                <Input
                  id="name"
                  type="text"
                  placeholder="Your runner name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  autoComplete="name"
                  disabled={loading}
                />
              </div>
              <Button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700 text-white" disabled={loading}>
                {loading ? "Signing in..." : "Sign in / Sign up"}
              </Button>
              <div className="relative my-2">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-2 text-muted-foreground">or</span>
                </div>
              </div>
              <Button type="button" variant="outline" className="w-full" onClick={handleQuickGuest} disabled={loading}>
                <Zap className="mr-2 h-4 w-4" />
                Continue as Guest
              </Button>
            </form>
            <p className="mt-4 text-xs text-muted-foreground text-center">
              Demo mode: no password needed. In production, this screen wires up to Firebase Auth (email/password + Google sign-in).
            </p>
          </Card>
        </div>
      </div>
      <footer className="text-center text-xs text-muted-foreground p-4">
        Ranova · A GPS territory-capture running game
      </footer>
    </div>
  );
}

function Feature({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1 p-2 rounded-lg bg-white/60 border border-slate-100">
      <div className="text-emerald-600">{icon}</div>
      <span className="text-xs font-medium">{label}</span>
    </div>
  );
}
