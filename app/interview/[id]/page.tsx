"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Loader2, Mic, Timer } from "lucide-react";
import { api, ApiFailure } from "@/lib/api";
import { ErrorNote } from "@/components/ui/error-note";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { StatusBadge, NeutralBadge } from "@/components/ui/badge";
import { StepProgress } from "@/components/ui/steps";
import { cn, mmss } from "@/lib/utils";
import { Wordmark } from "@/components/layout/app-shell";
import { VoiceMode } from "@/components/interview/voice-mode";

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
  const [voiceMode, setVoiceMode] = useState(false);
  const [tenglish, setTenglish] = useState(false);
  const [conversion, setConversion] = useState<string | null>(null);
  const [interim, setInterim] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [loadNonce, setLoadNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .get(`/interviews/${params.id}`)
      .then((res) => {
        if (!alive) return;
        setInterview(res.interview);
        setQuestion(res.question);
        if (!res.question) {
          router.replace(`/report/${params.id}`);
        }
      })
      .catch((err) => alive && setError(err instanceof ApiFailure ? err.message : "Could not load this interview."));
    return () => {
      alive = false;
    };
  }, [params.id, router, loadNonce]);

  // Put the cursor in the answer box as soon as a question arrives.
  useEffect(() => {
    if (!question || voiceMode) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [question?.id, voiceMode]);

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
      const res = await api.post(`/interviews/${params.id}/answers`, { question_id: question.id, text: answer, tenglish });
      setLastEval(res.evaluation);
      const converted = res.tenglish;
      if (converted?.applied) {
        setConversion("Converted to professional English before scoring. Your original words stay in the report.");
      } else if (converted?.detected && converted?.degraded) {
        setConversion("Tenglish detected, but conversion is unavailable right now, so this answer was scored exactly as you wrote it.");
      } else {
        setConversion(null);
      }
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
  }, [answer, busy, params.id, question, router, tenglish]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        submit();
      }
      if (e.key === "Escape" && voiceMode) {
        e.preventDefault();
        setVoiceMode(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submit, voiceMode]);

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
        {!voiceMode && question && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-border bg-card px-4 py-3">
            <div>
              <p className="text-[13px] font-medium">Sit it like a real interview</p>
              <p className="text-[12px] text-muted-foreground">Camera on, question read aloud, answer by voice. Typing always works too.</p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setVoiceMode(true)}>
              <Mic size={13} strokeWidth={1.5} />
              Start voice interview
            </Button>
          </div>
        )}
        {error && <ErrorNote message={error} onRetry={() => setLoadNonce((n) => n + 1)} />}

        {!question ? (
          error ? null : finishing ? (
            <div className="surface-card p-8" role="status" aria-label="Scoring your session">
              <p className="text-[13px] text-muted-foreground">Scoring your session…</p>
              <div className="mt-4 space-y-2">
                <Skeleton className="h-2.5 w-2/3 rounded-[4px] border-0" />
                <Skeleton className="h-2.5 w-1/2 rounded-[4px] border-0" />
              </div>
            </div>
          ) : (
            <div className="surface-card space-y-3 p-6 md:p-8" role="status" aria-label="Loading the next question">
              <Skeleton className="h-2.5 w-28 rounded-[4px] border-0" />
              <Skeleton className="h-5 w-11/12 rounded-[4px] border-0" />
              <Skeleton className="h-5 w-3/5 rounded-[4px] border-0" />
              <Skeleton className="mt-4 h-[132px] w-full" />
              <div className="flex items-center justify-between pt-1">
                <Skeleton className="h-8 w-40" />
                <Skeleton className="h-9 w-32" />
              </div>
            </div>
          )
        ) : (
          <>
            {voiceMode && (
              <div className="mb-4">
                <VoiceMode
                  question={question.text}
                  counter={`Question ${progress} of ${interview?.total_questions ?? 8}`}
                  answerText={answer}
                  interimText={interim}
                  onTranscript={(text) => setAnswer((prev) => (prev ? `${prev} ${text}` : text))}
                  onInterim={setInterim}
                  onExit={() => setVoiceMode(false)}
                  onSubmit={submit}
                  canSubmit={Boolean(answer.trim())}
                  busy={busy}
                  submitLabel="Submit answer"
                />
              </div>
            )}

            <div className="surface-card p-6 md:p-8">
              {!voiceMode && (
                <>
                  <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                    {(question.kind === "followup" ? "Follow-up" : `${question.topic || "Question"}`).toString().toUpperCase()} • CLAIM DEFENCE
                  </p>
                  <h1 className="mt-3 font-[family-name:var(--font-heading)] text-[19px] font-semibold leading-snug md:text-[21px]">{question.text}</h1>
                </>
              )}

              <Textarea
                ref={textareaRef}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={7}
                placeholder="Type your answer the way you would say it out loud. Name the trade-off and the number you measured."
                className="mt-5"
              />

              {tenglish && (
                <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
                  Answer in Telugu-English (Tenglish). It is rewritten as professional English before scoring, and the report keeps your
                  original wording next to it.
                </p>
              )}
              {conversion && (
                <p className="mt-2 rounded-[8px] border border-border bg-muted/50 px-3 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
                  {conversion}
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVoiceMode((on) => !on)}
                    className="inline-flex items-center gap-1.5 rounded-[10px] border border-border px-3 py-1.5 text-[12.5px] text-foreground hover:bg-muted"
                  >
                    <Mic size={13} strokeWidth={1.5} />
                    {voiceMode ? "Editing transcript" : "Answer by voice"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTenglish((on) => !on)}
                    aria-pressed={tenglish}
                    className={
                      tenglish
                        ? "inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--accent)] bg-[var(--accent)]/10 px-3 py-1.5 text-[12.5px] font-medium text-[var(--accent)]"
                        : "inline-flex items-center gap-1.5 rounded-[10px] border border-border px-3 py-1.5 text-[12.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                    }
                    title="Answer in Telugu-English. PrepPath converts it to professional English before scoring and keeps your original in the report."
                  >
                    Tenglish
                  </button>
                  <span className="metric-value text-[11.5px] text-muted-foreground">{words} words</span>
                  <span className="hidden text-[11.5px] text-muted-foreground sm:inline">Cmd/Ctrl + Enter</span>
                </div>
                {!voiceMode && (
                  <Button onClick={submit} disabled={busy || !answer.trim()}>
                    {busy && <Loader2 size={14} className="animate-spin" strokeWidth={1.5} />}
                    {busy ? "Scoring…" : "Submit answer"}
                    {!busy && <ArrowRight size={15} strokeWidth={1.5} />}
                  </Button>
                )}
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
