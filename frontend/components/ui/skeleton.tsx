import { cn } from "@/lib/utils";

/** A single shimmering block. aria-hidden so screen readers skip decoration. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-[10px] border border-border bg-muted/60", className)} />;
}

/** Card-shaped placeholder used while a page's main data loads. */
export function SkeletonCard({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("surface-card p-5", className)} role="status" aria-label="Loading">
      <Skeleton className="h-2.5 w-24 rounded-[4px] border-0" />
      <div className="mt-3.5 space-y-2.5">
        {Array.from({ length: lines }).map((_, i) => (
          <Skeleton key={i} className={cn("h-2.5 rounded-[4px] border-0", i === lines - 1 ? "w-2/3" : "w-full")} />
        ))}
      </div>
    </div>
  );
}
