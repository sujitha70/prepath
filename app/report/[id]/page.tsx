"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { StepProgress } from "@/components/ui/steps";
import { Card, CardLabel } from "@/components/ui/card";
import { StatusBadge, NeutralBadge } from "@/components/ui/badge";
import { AxisBar } from "@/components/ui/meter";
import { buttonClass } from "@/components/ui/button";
import { api, ApiFailure } from "@/lib/api";
import { ErrorNote } from "@/components/ui/error-note";

type Item = {
  question: { id: string; text: string; topic: string; kind: string; order_no: number; source?: string | null };
  answer:
    | {
        id: string;
        text: string;
        raw_text?: string | null;
        normalized_json?: { applied?: boolean; detected?: boolean; engine?: string | null; degraded?: boolean } | null;
        rubric_scores_json: Record<string, number>;
        score: number;
        defense_status: string;
        confidence_score: number;
        feedback_json: { missing_concepts: string[]; improved_phrasing: string; reasoning: string };
        model_version: string;
      }
    | null;
  claim: { text: string } | null;
};

type Report = {
  interview: { id: string; overall_score: number | null; created_at: string; model_version: string; status: string };
  items: Item[];
  defense_counts: Record<string, number>;
  overall_score: number | null;
  model_version: string;
  answered: number;
  total_questions: number;
};

const AXES = [
  ["correctness", "Correctness"],
  ["depth", "Depth"],
  ["clarity", "Clarity"],
  ["relevance", "Relevance"],
] as const;

export default function ReportPage() {
  const params = useParams<{ id: string }>();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .get(`/interviews/${params.id}/report`)
      .then((res) => alive && setReport(res))
      .catch((err) => alive && setError(err instanceof ApiFailure ? err.message : "Could not load that report."));
    return () => {
      alive = false;
    };
  }, [params.id, nonce]);

  const answered = report?.items.filter((i) => i.answer) ?? [];

  return (
    <AppShell
      title={report ? `Interview report — session #${report.interview.id.slice(0, 4)}` : "Interview report"}
      subtitle={report ? `Model: ${report.model_version} • ${report.answered} of ${report.total_questions} questions answered` : "Loading your rubric breakdown"}
      actions={<StepProgress current={4} compact />}
    >
      <div className="mb-6">
        <StepProgress current={4} />
      </div>

      {error && <ErrorNote message={error} onRetry={() => setNonce((n) => n + 1)} />}

      {!report ? (
        <div className="h-[220px] animate-pulse rounded-[10px] border border-border bg-muted/60" />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <CardLabel>Interview score</CardLabel>
              <p className="metric-value mt-2 text-[32px] leading-none">
                {report.overall_score != null ? Math.round(report.overall_score) : "—"}
                <span className="text-[14px] text-muted-foreground">/100</span>
              </p>
              <p className="mt-2 text-[12px] text-muted-foreground">Average of the four rubric axes</p>
            </Card>
            <Card>
              <CardLabel>Defence breakdown</CardLabel>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge status="Strong" />
                <span className="metric-value text-[13px]">{report.defense_counts.Strong ?? 0}</span>
                <StatusBadge status="Shaky" />
                <span className="metric-value text-[13px]">{report.defense_counts.Shaky ?? 0}</span>
                <StatusBadge status="At Risk" />
                <span className="metric-value text-[13px]">{report.defense_counts["At Risk"] ?? 0}</span>
              </div>
              <p className="mt-3 text-[12px] text-muted-foreground">One status per answered question</p>
            </Card>
            <Card>
              <CardLabel>Next actions</CardLabel>
              <ul className="mt-2 space-y-1.5 text-[12.5px]">
                <li>
                  <Link href="/practice" className="text-[var(--accent)] hover:underline">
                    Quiz your weakest topics
                  </Link>
                </li>
                <li>
                  <Link href="/roadmap" className="text-[var(--accent)] hover:underline">
                    This week&apos;s roadmap
                  </Link>
                </li>
                <li>
                  <Link href={`/interview/new?resume=${report.interview.id}`} className="text-[var(--accent)] hover:underline">
                    Retry a session
                  </Link>
                </li>
              </ul>
            </Card>
          </div>

          {answered.length === 0 && (
            <Card>
              <p className="text-[13px] text-muted-foreground">No answers recorded in this session yet.</p>
            </Card>
          )}

          <div className="space-y-3">
            {answered.map(({ question, answer, claim }) => (
              <Card key={question.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      Q{question.order_no} • {question.topic || question.kind}
                    </p>
                    {claim && <p className="mt-1 truncate text-[12.5px] text-muted-foreground">Claim: “{claim.text}”</p>}
                    <h3 className="mt-2 font-[family-name:var(--font-heading)] text-[15px] font-semibold leading-snug">{question.text}</h3>
                  </div>
                  {answer && <StatusBadge status={answer.defense_status} confidence={answer.confidence_score} />}
                </div>

                {answer && (
                  <>
                    <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2 sm:gap-x-8">
                      {AXES.map(([key, label]) => (
                        <AxisBar key={key} label={label} value={answer.rubric_scores_json?.[key] ?? 0} />
                      ))}
                    </div>

                    <div className="mt-4 space-y-3 border-t border-border pt-4 text-[13px] leading-relaxed">
                      <div>
                        <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">Your answer</p>
                        <p className="mt-1 text-muted-foreground">“{answer.text}”</p>
                        {answer.raw_text && answer.raw_text !== answer.text && (
                          <details className="mt-1.5">
                            <summary className="cursor-pointer text-[11px] text-[var(--accent)]">
                              Show what you actually said (Tenglish)
                            </summary>
                            <p className="mt-1 rounded-[8px] bg-muted/60 px-2.5 py-2 text-[12px] text-muted-foreground">“{answer.raw_text}”</p>
                          </details>
                        )}
                      </div>
                      {answer.feedback_json?.reasoning && (
                        <div>
                          <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">Feedback</p>
                          <p className="mt-1">{answer.feedback_json.reasoning}</p>
                        </div>
                      )}
                      {!!answer.feedback_json?.missing_concepts?.length && (
                        <div>
                          <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">Missing concepts</p>
                          <p className="mt-1">{answer.feedback_json.missing_concepts.join(", ")}</p>
                        </div>
                      )}
                      {answer.feedback_json?.improved_phrasing && (
                        <div className="rounded-[8px] border border-border bg-muted/50 px-3 py-2.5">
                          <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">Stronger phrasing</p>
                          <p className="mt-1">{answer.feedback_json.improved_phrasing}</p>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <NeutralBadge>Score {Math.round(answer.score)}/100</NeutralBadge>
                        <NeutralBadge>Engine: {answer.model_version}</NeutralBadge>
                        <NeutralBadge>Confidence {Math.round((answer.confidence_score ?? 0) * 100)}%</NeutralBadge>
                      </div>
                    </div>
                  </>
                )}
              </Card>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link href="/dashboard" className={buttonClass("primary")}>
              Back to overview
              <ArrowRight size={15} strokeWidth={1.5} />
            </Link>
            <Link href={`/interview/new`} className={buttonClass("secondary")}>
              <RotateCcw size={14} strokeWidth={1.5} />
              Retry with a new session
            </Link>
          </div>

          <p className="text-[11.5px] text-muted-foreground">
            Scores are practice guidance calibrated on rubric datasets, not hiring predictions. Three sessions a day keeps the free tier
            inside limits.
          </p>
        </div>
      )}
    </AppShell>
  );
}
