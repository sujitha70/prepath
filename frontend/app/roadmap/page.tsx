"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, BookOpen, Check } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { NeutralBadge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { api, ApiFailure } from "@/lib/api";
import { ErrorNote } from "@/components/ui/error-note";
import { SkeletonCard } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Step = {
  topic: string;
  label: string;
  week_no: number;
  why: string;
  level: string;
  claims: string[];
  guide: string;
  resources: { title: string; url: string; type: string }[];
  actions: { label: string; kind: string; topic?: string }[];
  status: string;
};

type Roadmap = {
  target_role: string;
  weeks: { week_no: number; steps: Step[] }[];
  has_resume: boolean;
  quiz_average: number | null;
  quiz_attempts: number;
  mastery: { topic: string; average: number; attempts: number; level: string }[];
  note: string;
  engine: string;
};

const LEVEL_CLASS: Record<string, string> = {
  weak: "text-[var(--status-risk-text)]",
  shaky: "text-[var(--status-shaky-text)]",
  untested: "text-muted-foreground",
  solid: "text-[var(--status-strong-text)]",
};

export default function RoadmapPage() {
  const [data, setData] = useState<Roadmap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const roadmap = await api.get("/roadmap");
      setData(roadmap);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not load your roadmap. Refresh to try again.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function setStatus(topic: string, status: string) {
    setBusy(topic);
    try {
      await api.post(`/roadmap/${encodeURIComponent(topic)}/status`, { status });
      setData((prev) =>
        prev
          ? {
              ...prev,
              weeks: prev.weeks.map((week) => ({
                ...week,
                steps: week.steps.map((step) => (step.topic === topic ? { ...step, status } : step)),
              })),
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not update that step.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell title="Roadmap" subtitle="A weekly plan ordered by what you actually get wrong">
      {error && (
        <ErrorNote
          message={error}
          onRetry={() => {
            setError(null);
            load();
          }}
        />
      )}

      <Card className="mb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardLabel>Plan for</CardLabel>
            <h2 className="mt-1 font-[family-name:var(--font-heading)] text-[17px] font-semibold">{data?.target_role ?? "your target role"}</h2>
            <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-muted-foreground">{data?.note ?? ""}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <NeutralBadge>Quiz average {data?.quiz_average ?? "—"}</NeutralBadge>
            <Button size="sm" variant="secondary" onClick={load} className="min-h-[40px]">
              Refresh from latest results
            </Button>
          </div>
        </div>
        {data && !data.has_resume && (
          <div className="mt-3">
            <p className="text-[13px] text-muted-foreground">The plan is generic until you score a resume.</p>
            <Link href="/start" className={buttonClass("primary", "sm", "mt-2")}>
              Upload a resume
            </Link>
          </div>
        )}
      </Card>

      {!data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonCard key={i} lines={i < 2 ? 5 : 4} />
          ))}
        </div>
      ) : data.weeks.length === 0 ? (
        <Card>
          <p className="text-[13px] text-muted-foreground">No topics yet. The plan is built from the claims in your resume.</p>
          <Link href="/start" className={buttonClass("primary", "sm", "mt-3")}>
            Score a resume
          </Link>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.weeks.map((week) => (
            <Card key={week.week_no}>
              <div className="flex items-baseline justify-between">
                <CardLabel>Week {week.week_no}</CardLabel>
                <span className="text-[11.5px] text-muted-foreground">
                  {week.steps.filter((s) => s.status === "done").length}/{week.steps.length} done
                </span>
              </div>
              <ul className="mt-3 space-y-3">
                {week.steps.map((step) => (
                  <li key={step.topic} className="rounded-[10px] border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-medium">{step.label}</span>
                        <span className={cn("text-[11.5px]", LEVEL_CLASS[step.level] ?? "text-muted-foreground")}>{step.level}</span>
                      </div>
                      <span className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground">{step.status}</span>
                    </div>
                    <p className="mt-1 text-[12px] text-muted-foreground">{step.why}</p>
                    {step.claims.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {step.claims.map((claim) => (
                          <li key={claim} className="text-[12px] text-muted-foreground">
                            · {claim}
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-2 text-[12.5px] leading-relaxed">{step.guide}</p>
                    {step.resources.map((resource) => (
                      <a
                        key={resource.url}
                        href={resource.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] text-[var(--accent)] hover:underline"
                      >
                        <BookOpen size={13} strokeWidth={1.5} />
                        {resource.title}
                      </a>
                    ))}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Link href={`/practice?topic=${encodeURIComponent(step.topic)}`} className={buttonClass("secondary", "sm")}>
                        Take quiz
                        <ArrowRight size={12} strokeWidth={1.5} />
                      </Link>
                      <Link href="/interview/new" className={buttonClass("ghost", "sm")}>
                        Practise interview
                      </Link>
                      {step.status !== "done" ? (
                        <Button size="sm" variant="ghost" onClick={() => setStatus(step.topic, "done")} disabled={busy === step.topic}>
                          <Check size={12} strokeWidth={2} />
                          Mark done
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => setStatus(step.topic, "todo")} disabled={busy === step.topic}>
                          Reopen
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}
