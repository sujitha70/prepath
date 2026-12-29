"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const STEPS = [
  { n: 1, label: "Upload resume", href: "/start" },
  { n: 2, label: "Score & corrections", href: "/resume" },
  { n: 3, label: "Mock interview", href: "/dashboard" },
  { n: 4, label: "Feedback report", href: "/dashboard" },
  { n: 5, label: "Learn & match jobs", href: "/jobs" },
];

export function StepProgress({ current, compact = false }: { current: number; compact?: boolean }) {
  if (compact) {
    return (
      <p className="text-[13px] text-muted-foreground md:hidden">
        Step <span className="metric-value text-foreground">{current}</span> of 5
      </p>
    );
  }
  return (
    <nav aria-label="PrepPath journey" className="hidden items-center gap-1 md:flex">
      {STEPS.map((step, i) => {
        const done = step.n < current;
        const active = step.n === current;
        return (
          <div key={step.n} className="flex items-center gap-1">
            <span
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px]",
                active && "bg-muted font-medium text-foreground",
                !active && "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "metric-value flex h-4 w-4 items-center justify-center rounded-full border text-[10px]",
                  done && "border-transparent bg-primary text-primary-foreground",
                  active && "border-[var(--ring)] text-[var(--ring)]",
                  !done && !active && "border-border",
                )}
              >
                {done ? <Check size={10} strokeWidth={2} /> : step.n}
              </span>
              {step.label}
            </span>
            {i < STEPS.length - 1 && <span className="h-px w-4 bg-border" aria-hidden="true" />}
          </div>
        );
      })}
    </nav>
  );
}
