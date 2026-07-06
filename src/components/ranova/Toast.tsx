"use client";

import { useAppStore } from "@/lib/store";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import { Card } from "@/components/ui/card";

export function Toast() {
  const toast = useAppStore((s) => s.toast);
  const clearToast = useAppStore((s) => s.clearToast);
  if (!toast) return null;
  const variant = toast.variant;
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 pointer-events-none w-full max-w-md px-4">
      <Card className={`p-3 shadow-lg pointer-events-auto flex items-center gap-2 text-sm ${
        variant === "success" ? "border-emerald-300 bg-emerald-50 text-emerald-900" :
        variant === "error" ? "border-red-300 bg-red-50 text-red-900" :
        "border-slate-200 bg-white text-slate-900"
      }`}>
        {variant === "success" && <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />}
        {variant === "error" && <AlertTriangle className="h-4 w-4 text-red-600 flex-shrink-0" />}
        {variant === "default" && <Info className="h-4 w-4 text-slate-500 flex-shrink-0" />}
        <span className="flex-1">{toast.message}</span>
        <button onClick={clearToast} aria-label="Dismiss" className="text-muted-foreground hover:text-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </Card>
    </div>
  );
}
