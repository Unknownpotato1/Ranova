"use client";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Crown, Trophy, X, AlertTriangle } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { ownerColor } from "@/components/ranova/MapCanvas";

export interface CaptureOutcome {
  ok: boolean;
  flagged?: boolean;
  reason?: string;
  flaggedReason?: string;
  attackerGainKm2?: number;
  capturedFromOthers?: Array<{ territoryId: string; ownerId: string; areaLostKm2: number }>;
  totalAreaKm2?: number;
  streak?: number;
}

export function CaptureResultDialog({
  outcome,
  onClose,
}: {
  outcome: CaptureOutcome | null;
  onClose: () => void;
}) {
  const currentUser = useAppStore((s) => s.currentUser);
  const units = useAppStore((s) => s.units);

  if (!outcome) return null;

  const fmtArea = (km2: number) => {
    if (units === "mi") return `${(km2 / 2.58999).toFixed(4)} mi²`;
    if (km2 < 0.01) return `${(km2 * 1_000_000).toFixed(0)} m²`;
    return `${km2.toFixed(4)} km²`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/50">
      <Card className="w-full max-w-md p-6 shadow-xl">
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            {outcome.ok ? (
              <div className="h-12 w-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <Crown className="h-7 w-7" />
              </div>
            ) : (
              <div className="h-12 w-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
                <AlertTriangle className="h-7 w-7" />
              </div>
            )}
            <div>
              <h2 className="text-lg font-bold">
                {outcome.ok ? "Territory captured!" : outcome.flagged ? "Run flagged" : "Run not captured"}
              </h2>
              <p className="text-xs text-muted-foreground">
                {outcome.ok ? "Your kingdom has grown." : "See details below."}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => { onClose(); }} className="p-1 h-7 w-7">
            <X className="h-4 w-4" />
          </Button>
        </div>

        {outcome.ok ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-center">
                <div className="text-xs text-emerald-700">New land gained</div>
                <div className="font-mono text-lg font-bold text-emerald-800">
                  +{fmtArea(outcome.attackerGainKm2 ?? 0)}
                </div>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-center">
                <div className="text-xs text-emerald-700">Total kingdom</div>
                <div className="font-mono text-lg font-bold text-emerald-800">
                  {fmtArea(outcome.totalAreaKm2 ?? 0)}
                </div>
              </div>
            </div>
            {outcome.capturedFromOthers && outcome.capturedFromOthers.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                <div className="text-xs text-red-700 mb-1 font-semibold flex items-center">
                  <Trophy className="h-3 w-3 mr-1" /> Stolen from rivals:
                </div>
                <ul className="space-y-1 text-xs text-red-800">
                  {outcome.capturedFromOthers.map((c) => (
                    <li key={c.territoryId} className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: ownerColor(c.ownerId, 0.85) }} />
                        {c.ownerId === currentUser?.id ? "You" : c.ownerId.slice(0, 8)}
                      </span>
                      <span className="font-mono">−{fmtArea(c.areaLostKm2)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {outcome.streak !== undefined && outcome.streak > 0 && (
              <div className="text-center text-sm text-orange-700 font-medium">
                🔥 {outcome.streak}-day streak!
              </div>
            )}
            <Button className="w-full bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => { onClose(); }}>
              <CheckCircle2 className="mr-2 h-4 w-4" /> Keep running
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900">
              {outcome.flaggedReason ?? outcome.reason ?? "The run did not qualify."}
            </div>
            <p className="text-xs text-muted-foreground">
              {outcome.flagged
                ? "Anti-cheat checks rejected this run. Walk or run normally with a clear GPS signal."
                : "Walk or run a closed loop that returns to your start point to capture territory."}
            </p>
            <Button variant="outline" className="w-full" onClick={() => { onClose(); }}>
              Got it
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
