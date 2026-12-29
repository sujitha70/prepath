"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Clock, RefreshCw, X } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { NeutralBadge } from "@/components/ui/badge";
import { Meter, ScoreRing } from "@/components/ui/meter";
import { Button, buttonClass } from "@/components/ui/button";
import { api, ApiFailure } from "@/lib/api";
import { ErrorNote } from "@/components/ui/error-note";
import { SkeletonCard } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type WeakTopic = {
  topic: string;
  label: string;
  level: string;
  claims: number;
  at_risk: number;
  shaky: number;
  mastery?: number | null;
  attempts?: number;
};

type Overview = {
  has_resume: boolean;
  target_role: string;
  weak_topics: WeakTopic[];
  quiz_average: number | null;
  quiz_attempts: number;
  recent: { id: string; topic: string; type: string; score: number | null; created_at: string }[];
  engine: string;
  assessment: { minutes: number; questions: number };
};

type QuizQuestion = {
  id: string;
  topic: string;
  claim_text: string | null;
  question: string;
  options: string[];
};

type Quiz = {
  id: string;
  topic: string;
  topic_label: string;
  type: string;
  engine: string;
  expires_at: string | null;
  question_count: number;
  questions: QuizQuestion[];
};

type Result = {
  attempt: { score: number; answered: number; total: number };
  results: {
    id: string;
    correct: boolean;
    correct_index: number;
    your_choice: number | null;
    explanation: string;
    question: string;
    claim_text: string | null;
  }[];
  topics: { topic: string; quiz_score: number; mastery_before: number | null; mastery_now: number | null; level: string | null }[];
  quiz_average: number | null;
};

const LEVEL_LABEL: Record<string, string> = {
  weak: "Weak",
  shaky: "Shaky",
  untested: "Not tested",
  solid: "Solid",
};

const LEVEL_CLASS: Record<string, string> = {
  weak: "text-[var(--status-risk-text)]",
  shaky: "text-[var(--status-shaky-text)]",
  untested: "text-muted-foreground",
  solid: "text-[var(--status-strong-text)]",
};

export default function PracticePage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoTopic, setAutoTopic] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const data = await api.get("/practice");
      setOverview(data);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not load practice. Refresh to try again.");
    }
  }, []);

  useEffect(() => {
    load();
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      setAutoTopic(params.get("topic"));
    }
  }, [load]);

  useEffect(() => {
    if (!quiz || quiz.type !== "assessment") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [quiz]);

  const startQuiz = useCallback(
    async (body: { topic?: string; type?: string }) => {
      setBusy(true);
      setError(null);
      try {
        const data = await api.post("/quizzes", body);
        setQuiz(data.quiz);
        setAnswers({});
        setIndex(0);
        setResult(null);
      } catch (err) {
        setError(err instanceof ApiFailure ? err.message : "Could not build that quiz. Try again.");
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (autoTopic && overview && !quiz && !result) {
      const match = overview.weak_topics.find((w) => w.topic === autoTopic);
      if (match) startQuiz({ topic: match.topic });
      setAutoTopic(null);
    }
  }, [autoTopic, overview, quiz, result, startQuiz]);

  const current = quiz?.questions[index];
  const answeredCount = Object.keys(answers).length;

  const secondsLeft = useMemo(() => {
    if (!quiz?.expires_at) return null;
    return Math.max(0, Math.round((new Date(quiz.expires_at).getTime() - now) / 1000));
  }, [quiz, now]);

  async function submit() {
    if (!quiz) return;
    setBusy(true);
    setError(null);
    try {
      const payload = quiz.questions.map((q) => ({
        item_id: q.id,
        choice: answers[q.id] ?? null,
      }));
      const data = await api.post(`/quizzes/${quiz.id}/attempts`, { answers: payload });
      setResult(data);
      setQuiz(null);
      load();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not submit that attempt. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell title="Practice" subtitle="Quizzes built from your weakest claims, and a timed mixed assessment">
      {error && (
        <ErrorNote
          message={error}
          onRetry={() => {
            setError(null);
            if (quiz) return;
            load();
          }}
          retryLabel={quiz ? "Dismiss" : "Try again"}
        />
      )}

      {quiz && current ? (
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <CardLabel>{quiz.type === "assessment" ? "Timed mixed assessment" : "Topic quiz"}</CardLabel>
              <h2 className="mt-1 font-[family-name:var(--font-heading)] text-[17px] font-semibold">
                {quiz.topic_label} · question {index + 1} of {quiz.questions.length}
              </h2>
            </div>
            <div className="flex items-center gap-3 text-[12px] text-muted-foreground">
              {secondsLeft !== null && (
                <span className={cn("inline-flex items-center gap-1", secondsLeft < 60 && "text-[var(--status-risk-text)]")}>
                  <Clock size={13} strokeWidth={1.5} />
                  {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")} left
                </span>
              )}
              <span>{answeredCount} answered</span>
            </div>
          </div>
          <Meter value={((index + 1) / quiz.questions.length) * 100} className="mt-4" />

          {current.claim_text && (
            <p className="mt-5 rounded-[8px] border border-dashed border-border px-3 py-2 text-[12.5px] text-muted-foreground">
              Your claim: <span className="text-foreground">{current.claim_text}</span>
            </p>
          )}
          <p className="mt-4 text-[14.5px] leading-relaxed">{current.question}</p>

          <div className="mt-4 space-y-2">
            {current.options.map((option, optionIndex) => {
              const selected = answers[current.id] === optionIndex;
              return (
                <button
                  key={optionIndex}
                  type="button"
                  onClick={() => setAnswers((prev) => ({ ...prev, [current.id]: optionIndex }))}
                  className={cn(
                    "flex w-full items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-left text-[13.5px] transition-colors duration-150",
                    selected ? "border-[var(--ring)] bg-muted" : "border-border hover:bg-muted/60",
                  )}
                >
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border">
                    {selected && <span className="h-2 w-2 rounded-full bg-primary" />}
                  </span>
                  <span>{option}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>
                Back
              </Button>
              {index < quiz.questions.length - 1 ? (
                <Button size="sm" onClick={() => setIndex((i) => i + 1)}>
                  Next question
                </Button>
              ) : (
                <Button size="sm" onClick={submit} disabled={busy || answeredCount === 0}>
                  {busy ? "Scoring..." : "Submit attempt"}
                </Button>
              )}
            </div>
            <button
              type="button"
              className="text-[12.5px] text-muted-foreground hover:text-foreground"
              onClick={() => {
                setQuiz(null);
                setAnswers({});
              }}
            >
              Discard this quiz
            </button>
          </div>
        </Card>
      ) : result ? (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <ScoreRing value={result.attempt.score} />
                <div>
                  <CardLabel>Attempt scored</CardLabel>
                  <p className="mt-1 text-[13.5px] text-muted-foreground">
                    {result.results.filter((r) => r.correct).length} of {result.attempt.total} correct ·{" "}
                    {result.attempt.answered} answered
                  </p>
                  <p className="mt-1 text-[12.5px] text-muted-foreground">
                    Quiz average now {result.quiz_average ?? "—"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => startQuiz({ type: "assessment" })} disabled={busy}>
                  New assessment
                </Button>
                <Link href="/roadmap" className={buttonClass("secondary", "sm")}>
                  Open roadmap
                  <ArrowRight size={13} strokeWidth={1.5} />
                </Link>
              </div>
            </div>

            {result.topics.length > 0 && (
              <div className="mt-5 border-t border-border pt-4">
                <CardLabel>What this changed</CardLabel>
                <ul className="mt-2 space-y-1.5 text-[13px]">
                  {result.topics.map((topic) => (
                    <li key={topic.topic} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{topic.topic}</span>
                      <span className="text-muted-foreground">
                        scored {Math.round(topic.quiz_score)} · mastery{" "}
                        {topic.mastery_before != null ? Math.round(topic.mastery_before) : "—"} →{" "}
                        {topic.mastery_now != null ? Math.round(topic.mastery_now) : "—"}
                      </span>
                      {topic.level && <NeutralBadge>{LEVEL_LABEL[topic.level] ?? topic.level}</NeutralBadge>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card>
            <CardLabel>Every item, and why</CardLabel>
            <ul className="mt-3 divide-y divide-border">
              {result.results.map((item, i) => (
                <li key={item.id} className="py-3">
                  <div className="flex items-start gap-2">
                    <span
                      className={cn(
                        "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
                        item.correct ? "bg-primary text-primary-foreground" : "border border-[var(--status-risk-text)] text-[var(--status-risk-text)]",
                      )}
                    >
                      {item.correct ? <Check size={10} strokeWidth={3} /> : <X size={10} strokeWidth={3} />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px]">
                        {i + 1}. {item.question}
                      </p>
                      {item.explanation && <p className="mt-1 text-[12.5px] text-muted-foreground">{item.explanation}</p>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setResult(null)}>
                Back to practice
              </Button>
            </div>
          </Card>
        </div>
      ) : !overview ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]">
          <SkeletonCard lines={5} />
          <div className="space-y-4">
            <SkeletonCard lines={3} />
            <SkeletonCard lines={2} />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Card>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <CardLabel>Weak topics from your own claims</CardLabel>
                <span className="text-[11.5px] text-muted-foreground">{overview?.target_role}</span>
              </div>
              {!overview?.has_resume ? (
                <div className="mt-3">
                  <p className="text-[13.5px] text-muted-foreground">
                    Quizzes are built from your resume claims. Score a resume first.
                  </p>
                  <Link href="/start" className={buttonClass("primary", "sm", "mt-3")}>
                    Upload a resume
                  </Link>
                </div>
              ) : overview.weak_topics.length === 0 ? (
                <p className="mt-3 text-[13.5px] text-muted-foreground">
                  No claims yet. Re-score your resume, then come back.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {overview.weak_topics.map((topic) => (
                    <li key={topic.topic} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-medium">{topic.label}</span>
                          <span className={cn("text-[11.5px]", LEVEL_CLASS[topic.level] ?? "text-muted-foreground")}>
                            {LEVEL_LABEL[topic.level] ?? topic.level}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                          {topic.claims} claim(s)
                          {topic.at_risk ? ` · ${topic.at_risk} at risk` : ""}
                          {topic.shaky ? ` · ${topic.shaky} shaky` : ""}
                          {topic.mastery != null ? ` · mastery ${Math.round(topic.mastery)}` : " · not tested"}
                        </p>
                        <Meter value={topic.mastery ?? 0} className="mt-1.5" />
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => startQuiz({ topic: topic.topic })} disabled={busy}>
                        Start quiz
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <div className="space-y-4">
              <Card>
                <CardLabel>Timed mixed assessment</CardLabel>
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                  {overview?.assessment.questions ?? 8} questions across your weakest topics,{" "}
                  {overview?.assessment.minutes ?? 10} minutes, no going back after it expires. Scored like a quiz and folded into
                  your readiness score.
                </p>
                <Button className="mt-3" size="sm" onClick={() => startQuiz({ type: "assessment" })} disabled={busy || !overview?.has_resume}>
                  {busy ? "Building..." : "Start assessment"}
                </Button>
              </Card>

              <Card>
                <div className="flex items-baseline justify-between">
                  <CardLabel>Quiz average</CardLabel>
                  <span className="metric-value text-[15px]">{overview?.quiz_average ?? "—"}</span>
                </div>
                <p className="mt-1 text-[11.5px] text-muted-foreground">
                  {overview?.quiz_attempts ?? 0} attempt(s). This is 25% of your readiness score.
                </p>
                <div className="mt-3 border-t border-border pt-3">
                  <CardLabel>Recent attempts</CardLabel>
                  {overview?.recent.length ? (
                    <ul className="mt-2 space-y-1.5 text-[12.5px]">
                      {overview.recent.map((attempt) => (
                        <li key={attempt.id + attempt.created_at} className="flex items-center justify-between gap-2">
                          <span className="truncate text-muted-foreground">{attempt.type === "assessment" ? "Assessment" : attempt.topic}</span>
                          <span className="metric-value">{attempt.score != null ? Math.round(attempt.score) : "—"}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-[12.5px] text-muted-foreground">No attempts yet.</p>
                  )}
                </div>
              </Card>

              <Card>
                <CardLabel>Engine</CardLabel>
                <p className="mt-1 break-words text-[12px] text-muted-foreground">{overview?.engine ?? "—"}</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                  Items are generated from your claims. If the hosted model is unavailable the offline builder writes them instead, and
                  the label says which one ran.
                </p>
              </Card>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
