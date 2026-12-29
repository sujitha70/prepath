"use client";

import { RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Plain-language failure with a retry. Every fetch and submit path uses this so a
 * dead end always has a way forward.
 */
export function ErrorNote({
  message,
  onRetry,
  retryLabel = "Try again",
  className,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-border bg-[var(--status-risk-bg)] px-3 py-2",
        className,
      )}
    >
      <p className="text-[12.5px] text-[var(--status-risk-text)]">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-[6px] border border-border bg-background px-2.5 py-1 text-[12px] font-medium hover:bg-muted"
        >
          <RotateCw size={12} strokeWidth={1.5} />
          {retryLabel}
        </button>
      )}
    </div>
  );
}
