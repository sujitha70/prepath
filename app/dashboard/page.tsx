"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { AppShell, useSession } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { StatusBadge, NeutralBadge } from "@/components/ui/badge";
import { ScoreRing, Meter } from "@/components/ui/meter";
import { buttonClass } from "@/components/ui/button";
import { api } from "@/lib/api";
import { ErrorNote } from "@/components/ui/error-note";
import { cn } from "@/lib/utils";

type Dash = {
  readiness: number;
  resume: { id: string; score: number | null; version: number; claims_count: number; suggestions_pending: number; engine?: string } | null;
  interview: { id: string; score: number | null; status: string; answered: number; total_questions: number } | null;
  next_step: { kind: string; title: string; body: string; cta: string; href: string };
  focus: { id: string; text: string; status: string; confidence: number; section: string }[];
  journey: { key: string; label: string; done: boolean; current: boolean; meta?: string | null }[];
  counts: { claims: number; strong: number; shaky: number; at_risk: number };
  mastery: { topic: string; attempts: number; average: number; last: number | null; trend: number | null; level: string }[];
  patterns: { kind: string; title: string; detail: string }[];
  difficulty: { level: string; label: string; followup_cap: number };
  interviews_today: number;
  interviews_left: number;
  daily_limit: number;
  engine: string;
  llm_configured: boolean;
};

export default function DashboardPage() {
  const { user } = useSession();
  const [dash, setDash] = useState<Dash | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .get("/dashboard")
      .then((res) => alive && setDash(res))
      .catch(() => alive && setError("Could not load your dashboard."));
    return () => {
      alive = false;
    };
  }, [nonce]);

  const gradYear = user?.grad_year ? `Class of ${user.grad_year}` : "Class of 2028";
  const role = user?.target_role || "Set a target role";

  return (
    <AppShell
      title="Overview"
      subtitle={`${role} • ${gradYear}`}
      actions={
        dash ? (
          <div className="surface-card flex items-center gap-2 px-3 py-1.5">
            <span className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Readiness</span>
            <span className="metric-value text-[13px]">{dash.readiness}%</span>
          </div>
        ) : null
      }
    >
      {error && <ErrorNote message={error} onRetry={() => setNonce((n) => n + 1)} />}

      {!dash ? (
        <div className="space-y-3">
          <div className="h-[112px] animate-pulse rounded-[10px] border border-border bg-muted/60" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[104px] animate-pulse rounded-[10px] border border-border bg-muted/60" />
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <Card className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <CardLabel>Next step</CardLabel>
              <h2 className="mt-2 font-[family-name:var(--font-heading)] text-[17px] font-semibold">{dash.next_step.title}</h2>
              <p className="mt-1 max-w-[62ch] text-[13.5px] leading-relaxed text-muted-foreground">{dash.next_step.body}</p>
              {typeof dash.daily_limit === "number" && (
                <p className="mt-2 text-[12px] text-muted-foreground">
                  Mock interviews today: <span className="metric-value text-foreground">{dash.interviews_today}</span> of {dash.daily_limit}
                  {dash.interviews_left === 0 ? " - all used, they reset at midnight UTC." : ` - ${dash.interviews_left} left`}
                </p>
              )}
            </div>
            <Link href={dash.next_step.href} className={buttonClass("primary", "md", "shrink-0")}>
              {dash.next_step.cta}
              <ArrowRight size={15} strokeWidth={1.5} />
            </Link>
          </Card>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="flex items-center gap-4">
              <ScoreRing value={dash.readiness} label="ready" />
              <div>
                <CardLabel>Readiness</CardLabel>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                  Resume 25% + interview 50% + quizzes 25%
                </p>
              </div>
            </Card>
            <Card>
              <CardLabel>Resume</CardLabel>
              {dash.resume?.score != null ? (
                <>
                  <p className="metric-value mt-2 text-[26px] leading-none">
                    {Math.round(dash.resume.score)}
                    <span className="text-[14px] text-muted-foreground">/100</span>
                  </p>
                  <p className="mt-2 text-[12px] text-muted-foreground">
                    {dash.counts.claims} claims extracted • v{dash.resume.version}
                  </p>
                  <Meter value={dash.resume.score} className="mt-3" />
                </>
              ) : (
                <p className="mt-3 text-[12.5px] text-muted-foreground">
                  No resume yet.{" "}
                  <Link href="/start" className="text-[var(--accent)] hover:underline">
                    Step 1 takes a minute.
                  </Link>
                </p>
              )}
            </Card>
            <Card>
              <CardLabel>Interview</CardLabel>
              {dash.interview ? (
                <>
                  <p className="metric-value mt-2 text-[26px] leading-none">
                    {dash.interview.score != null ? Math.round(dash.interview.score) : "—"}
                    <span className="text-[14px] text-muted-foreground">/100</span>
                  </p>
                  <p className="mt-2 text-[12px] text-muted-foreground">
                    {dash.interview.status === "completed"
                      ? "Rubric average"
                      : `${dash.interview.answered} of ${dash.interview.total_questions} answered`}
                  </p>
                  <Meter value={dash.interview.score ?? 0} className="mt-3" />
                </>
              ) : (
                <p className="mt-3 text-[12.5px] text-muted-foreground">
                  {dash.resume ? "Not started yet." : "Unlocks after your resume is scored."}
                </p>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <div className="flex items-baseline justify-between">
                <CardLabel>Where to focus next</CardLabel>
                <span className="metric-value text-[11px] text-muted-foreground">
                  {dash.counts.shaky} shaky / {dash.counts.at_risk} at risk
                </span>
              </div>
              {dash.focus.length ? (
                <ul className="mt-3 divide-y divide-border">
                  {dash.focus.map((claim) => (
                    <li key={claim.id} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0 flex-1 truncate text-[13px]" title={claim.text}>
                        {claim.text}
                      </span>
                      <StatusBadge status={claim.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-[12.5px] text-muted-foreground">
                  {dash.resume ? "Nothing flagged. Every claim reads defensible." : "Upload a resume to see the claims that need work."}
                </p>
              )}
              <Link href="/practice" className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] text-[var(--accent)] hover:underline">
                Practice weak areas
                <ArrowRight size={13} strokeWidth={1.5} />
              </Link>
            </Card>

            <Card>
              <CardLabel>Your prep journey</CardLabel>
              <ul className="mt-3 space-y-2.5">
                {dash.journey.map((step) => (
                  <li key={step.key} className="flex items-center gap-2.5 text-[13px]">
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                        step.done && "border-transparent bg-primary text-primary-foreground",
                        !step.done && step.current && "border-[var(--ring)]",
                        !step.done && !step.current && "border-border",
                      )}
                    >
                      {step.done && <Check size={10} strokeWidth={2.5} />}
                    </span>
                    <span className={cn("flex-1", !step.done && !step.current && "text-muted-foreground")}>{step.label}</span>
                    {step.meta && <span className="metric-value text-[11px] text-muted-foreground">{step.meta}</span>}
                  </li>
                ))}
              </ul>
              <div className="mt-4 border-t border-border pt-3">
                <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Suggested this week</p>
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  {dash.interview?.status === "completed"
                    ? "Re-answer the two weakest questions, then retry the session to compare scores."
                    : "Finish one mock interview first. The roadmap builds itself from what you miss."}
                </p>
              </div>
            </Card>
          </div>

          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <CardLabel>What PrepPath learned from your answers</CardLabel>
              <span className="text-[11.5px] text-muted-foreground">{dash.difficulty.label}</span>
            </div>
            {dash.mastery.length === 0 && dash.patterns.length === 0 ? (
              <p className="mt-3 text-[12.5px] text-muted-foreground">
                Nothing learned yet. Every answer you submit is scored, stored against its topic, and used to pick the next session.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-6 md:grid-cols-2">
                <div>
                  <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">Topic mastery</p>
                  {dash.mastery.length === 0 ? (
                    <p className="mt-2 text-[12.5px] text-muted-foreground">No topic history yet.</p>
                  ) : (
                    <ul className="mt-2 space-y-2.5">
                      {dash.mastery.map((m) => (
                        <li key={m.topic}>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="min-w-0 flex-1 truncate text-[12.5px]" title={m.topic}>
                              {m.topic}
                            </span>
                            <span className="metric-value text-[11.5px] text-muted-foreground">
                              {m.average}/100 · {m.attempts}x
                              {m.trend !== null && m.trend !== 0 ? (m.trend > 0 ? ` · +${m.trend}` : ` · ${m.trend}`) : ""}
                            </span>
                          </div>
                          <Meter value={m.average} className="mt-1" />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">Patterns detected</p>
                  {dash.patterns.length === 0 ? (
                    <p className="mt-2 text-[12.5px] text-muted-foreground">No repeat pattern yet. Two answers on the same topic start one.</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {dash.patterns.map((p) => (
                        <li key={p.title} className="border-l-2 border-border pl-2.5">
                          <p className="text-[12.5px] font-medium">{p.title}</p>
                          <p className="text-[11.5px] leading-relaxed text-muted-foreground">{p.detail}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
            <p className="mt-4 border-t border-border pt-3 text-[11px] text-muted-foreground">
              Stored per answer: rubric scores, defense status, confidence, topic. Weakest topics and at-risk claims lead the next session; difficulty
              follows your last three answers. The scoring model itself does not change until the fine-tuned checkpoints are trained.
            </p>
          </Card>

          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
            <NeutralBadge>Engine: {dash.engine}</NeutralBadge>
            {!dash.llm_configured && <NeutralBadge>Heuristic mode: no LLM key configured</NeutralBadge>}
            <span>Scores are practice guidance, not hiring predictions.</span>
          </div>
        </div>
      )}
    </AppShell>
  );
}
