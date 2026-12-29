"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { NeutralBadge } from "@/components/ui/badge";
import { api, ApiFailure } from "@/lib/api";

type Metrics = {
  status: string;
  active_engine: string;
  trained_models: string[];
  targets: Record<string, { model: string; target: string }>;
  evaluations: unknown[];
  calibration: { answers: number; avg_score: number | null; avg_confidence: number | null; gap: number | null; buckets: { band: string; answers: number; avg_score: number | null }[] };
  live: { resumes_analysed: number; answers_scored: number; inference: Record<string, { calls: number; p95_ms: number; avg_ms: number }> };
  note: string;
};

export default function AdminPage() {
  const [data, setData] = useState<Metrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get("/admin/models/metrics")
      .then(setData)
      .catch((err) => setError(err instanceof ApiFailure ? err.message : "Could not load model metrics."));
  }, []);

  return (
    <AppShell title="Admin & model ops" subtitle="Evaluation benchmarks, active versions and live latency">
      {error && <p className="mb-4 text-[13px] text-[var(--status-risk-text)]">{error}</p>}
      {!data ? (
        <div className="h-[200px] animate-pulse rounded-[10px] border border-border bg-muted/60" />
      ) : (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardLabel>Active inference</CardLabel>
              <div className="flex flex-wrap gap-2">
                <NeutralBadge>{data.status}</NeutralBadge>
                <NeutralBadge>Engine: {data.active_engine}</NeutralBadge>
              </div>
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">{data.note}</p>
            <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Resumes analysed</p>
                <p className="metric-value mt-1 text-[20px]">{data.live.resumes_analysed}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Answers scored</p>
                <p className="metric-value mt-1 text-[20px]">{data.live.answers_scored}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Inference P95</p>
                <p className="metric-value mt-1 text-[20px]">
                  {Object.values(data.live.inference)[0]?.p95_ms ? `${Math.round(Object.values(data.live.inference)[0].p95_ms)} ms` : "—"}
                </p>
              </div>
            </div>
          </Card>

          <Card>
            <CardLabel>Score vs confidence calibration</CardLabel>
            {data.calibration.answers === 0 ? (
              <p className="mt-2 text-[12.5px] text-muted-foreground">No scored answers yet.</p>
            ) : (
              <>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Answers</p>
                    <p className="metric-value mt-1 text-[20px]">{data.calibration.answers}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Avg score</p>
                    <p className="metric-value mt-1 text-[20px]">{data.calibration.avg_score}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Confidence gap</p>
                    <p className="metric-value mt-1 text-[20px]">{data.calibration.gap}</p>
                  </div>
                </div>
                <div className="mt-4 divide-y divide-border border-t border-border">
                  {data.calibration.buckets.map((b) => (
                    <div key={b.band} className="flex items-center justify-between py-2 text-[12.5px]">
                      <span className="text-muted-foreground">{b.band}</span>
                      <span className="metric-value">
                        {b.answers} answers · {b.avg_score ?? "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
            <p className="mt-3 text-[11.5px] text-muted-foreground">
              A positive gap means answers are rated more confidently than they score. Recalibrate the scoring head once the fine-tuned
              rubric model is trained.
            </p>
          </Card>

          <Card>
            <CardLabel>Planned checkpoints (not trained yet)</CardLabel>
            <div className="mt-3 divide-y divide-border">
              {Object.entries(data.targets).map(([key, value]) => (
                <div key={key} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
                  <div>
                    <p className="text-[13px] font-medium">{key.replace(/_/g, " ")}</p>
                    <p className="text-[11.5px] text-muted-foreground">{value.model}</p>
                  </div>
                  <span className="metric-value text-[11.5px] text-muted-foreground">{value.target}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11.5px] text-muted-foreground">
              These are the spec&apos;s acceptance targets. No metrics are shown as achieved because no fine-tuned checkpoint has been
              trained or evaluated yet.
            </p>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
