"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Loader2, Mic, Timer } from "lucide-react";
import { api, ApiFailure } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { StatusBadge, NeutralBadge } from "@/components/ui/badge";
import { StepProgress } from "@/components/ui/steps";
import { cn, mmss } from "@/lib/utils";
import { Wordmark } from "@/components/layout/app-shell";

type Claim = { id: string; text: string; entity_type: string; defense_status: string; confidence_score: number } | null;
type Question = { id: string; text: string; topic: string; kind: string; order_no: number; claim: Claim };
type Interview = { id: string; status: string; total_questions: number; answered: number; overall_score: number | null; model_version: string };
type Evaluation = {
  rubric: Record<string, number>;
  score: number;
  defense_status: string;
  confidence: number;
  missing_concepts: string[];
  improved_phrasing: string;
  reasoning: string;
};

export default function InterviewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [interview, setInterview] = useState<Interview | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [answer, setAnswer] = useState("");
  const [lastEval, setLastEval] = useState<Evaluation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api
      .get(`/interviews/${params.id}`)
      .then((res) => {
        setInterview(res.interview);
        setQuestion(res.question);
        if (!res.question) {
          router.replace(`/report/${params.id}`);
        }
      })
      .catch((err) => setError(err instanceof ApiFailure ? err.message : "Could not load this interview."));
  }, [params.id, router]);

  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  // Keep typed answers if a submit fails (spec 13.2: never lose the user's answer).
  useEffect(() => {
    if (!question) return;
    const key = `pp-draft-${question.id}`;
    const saved = typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    // Never clobber text the user has already typed for this question.
    setAnswer((prev) => prev || saved || "");
  }, [question]);

  useEffect(() => {
    if (!question) return;
    if (typeof window !== "undefined") window.localStorage.setItem(`pp-draft-${question.id}`, answer);
  }, [answer, question]);

  const words = useMemo(() => answer.trim().split(/\s+/).filter(Boolean).length, [answer]);

  const submit = useCallback(async () => {
    if (!question || !answer.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post(`/interviews/${params.id}/answers`, { question_id: question.id, text: answer });
      setLastEval(res.evaluation);
      setInterview(res.interview);
      if (typeof window !== "undefined") window.localStorage.removeItem(`pp-draft-${question.id}`);
      if (res.question) {
        setQuestion(res.question);
        setAnswer("");
      } else {
        const finished = await api.post(`/interviews/${params.id}/finish`);
        setFinishing(true);
        router.replace(`/report/${params.id}`);
        void finished;
      }
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not submit that answer. Your text is kept.");
    } finally {
      setBusy(false);
    }
  }, [answer, busy, params.id, question, router]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submit]);

  const progress = interview ? Math.min(interview.answered + 1, interview.total_questions) : 1;
  const pct = interview ? (interview.answered / Math.max(1, interview.total_questions)) * 100 : 0;

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-[1000px] items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-4">
            <Wordmark href="/dashboard" />
            <span className="hidden text-[13px] text-muted-foreground sm:inline">
              AI mock interview — session #{params.id.slice(0, 4)}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden items-center gap-2 sm:flex">
              <span className="metric-value text-[12px] text-muted-foreground">
                Question {progress} of {interview?.total_questions ?? 8}
              </span>
              <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                <span className="block h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${pct}%` }} />
              </span>
            </div>
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Timer size={14} strokeWidth={1.5} />
              <span className="metric-value text-[12.5px]">{mmss(seconds)}</span>
            </span>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1000px] px-5 pt-4">
        <StepProgress current={3} />
      </div>

      <main className="mx-auto w-full max-w-3xl px-4 py-8 md:py-10">
        {error && (
          <p className="mb-4 rounded-[8px] border border-border bg-[var(--status-risk-bg)] px-3 py-2 text-[12.5px] text-[var(--status-risk-text)]">{error}</p>
        )}

        {!question ? (
          <div className="surface-card p-8">
            <p className="text-[13px] text-muted-foreground">{finishing ? "Scoring your session…" : "Loading the next question…"}</p>
          </div>
        ) : (
          <>
            <div className="surface-card p-6 md:p-8">
              <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {(question.kind === "followup" ? "Follow-up" : `${question.topic || "Question"}`).toString().toUpperCase()} • CLAIM DEFENCE
              </p>
              <h1 className="mt-3 font-[family-name:var(--font-heading)] text-[19px] font-semibold leading-snug md:text-[21px]">{question.text}</h1>

              <Textarea
                ref={textareaRef}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={7}
                placeholder="Type your answer the way you would say it out loud. Name the trade-off and the number you measured."
                className="mt-5"
              />

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled
                    title="Voice answers need Whisper ASR, which is Phase 2 work."
                    className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-[10px] border border-border px-3 py-1.5 text-[12.5px] text-muted-foreground"
                  >
                    <Mic size={13} strokeWidth={1.5} />
                    Speak answer (Phase 2)
                  </button>
                  <span className="metric-value text-[11.5px] text-muted-foreground">{words} words</span>
                  <span className="hidden text-[11.5px] text-muted-foreground sm:inline">Cmd/Ctrl + Enter</span>
                </div>
                <Button onClick={submit} disabled={busy || !answer.trim()}>
                  {busy && <Loader2 size={14} className="animate-spin" strokeWidth={1.5} />}
                  {busy ? "Scoring…" : "Submit answer"}
                  {!busy && <ArrowRight size={15} strokeWidth={1.5} />}
                </Button>
              </div>
            </div>

            {lastEval && (
              <div className="mt-3 surface-card flex flex-wrap items-center gap-3 px-5 py-3 text-[12.5px]">
                <span className="text-muted-foreground">Last answer</span>
                <span className="metric-value">{lastEval.score}/100</span>
                <StatusBadge status={lastEval.defense_status} confidence={lastEval.confidence} />
                <span className="text-muted-foreground">{lastEval.reasoning}</span>
              </div>
            )}

            {question.claim && (
              <div className="mt-3 surface-card p-5">
                <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Claim under scrutiny</p>
                <p className="mt-1.5 text-[13px] leading-relaxed">“{question.claim.text}”</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={question.claim.defense_status} confidence={question.claim.confidence_score} />
                  <NeutralBadge>{question.claim.entity_type}</NeutralBadge>
                </div>
                <p className="mt-3 border-t border-border pt-2.5 text-[12px] text-muted-foreground">
                  Tip: state the concrete trade-off, how you measured the result, and what you would do differently.
                </p>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between text-[11.5px] text-muted-foreground">
              <Link href="/dashboard" className="hover:text-foreground">
                Leave and come back later
              </Link>
              <span>Answers are saved as you submit them.</span>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
