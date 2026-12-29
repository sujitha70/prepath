import { cn } from "@/lib/utils";

const MAP: Record<string, { color: string; bg: string; label: string }> = {
  Strong: { color: "var(--status-strong-text)", bg: "var(--status-strong-bg)", label: "Strong" },
  Shaky: { color: "var(--status-shaky-text)", bg: "var(--status-shaky-bg)", label: "Shaky" },
  "At Risk": { color: "var(--status-risk-text)", bg: "var(--status-risk-bg)", label: "At Risk" },
};

export function StatusBadge({
  status,
  confidence,
  className,
}: {
  status?: string | null;
  confidence?: number | null;
  className?: string;
}) {
  const key = status && MAP[status] ? status : "Shaky";
  const tone = MAP[key];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-medium", className)}
      style={{ color: tone.color, backgroundColor: tone.bg }}
    >
      {tone.label}
      {typeof confidence === "number" && (
        <span className="metric-value text-[11px] opacity-80">{Math.round(confidence * 100)}% conf</span>
      )}
    </span>
  );
}

export function NeutralBadge({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground", className)}>
      {children}
    </span>
  );
}
