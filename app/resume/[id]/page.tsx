"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Download, Loader2 } from "lucide-react";
import { RepoPicker } from "@/components/interview/repo-picker";
import { AppShell } from "@/components/layout/app-shell";
import { StepProgress } from "@/components/ui/steps";
import { Card, CardLabel } from "@/components/ui/card";
import { StatusBadge, NeutralBadge } from "@/components/ui/badge";
import { Meter } from "@/components/ui/meter";
import { Button, buttonClass } from "@/components/ui/button";
import { api, ApiFailure } from "@/lib/api";
import { ErrorNote } from "@/components/ui/error-note";
import { cn } from "@/lib/utils";

type Claim = { id: string; text: string; entity_type: string; section: string; defense_status: string; confidence_score: number };
type Suggestion = { id: string; section: string; original: string; suggested: string; reason: string; kind: string; status: string };
type Section = { section: string; heading: string; lines: { text: string; bullet: boolean }[] };
type Payload = {
  resume: {
    id: string;
    file_name: string;
    score: number;
    subscores: Record<string, number>;
    summary: string;
    strengths: string[];
    risks: string[];
    version: number;
    created_at: string;
    engine: string;
    degraded: boolean;
    pii: { emails?: number; phones?: number };
    target_role?: string;
  };
  sections: Section[];
  claims: Claim[];
  suggestions: Suggestion[];
};

export default function ResumePage() {
  const [repo, setRepo] = useState<any>(null);
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .get(`/resumes/${params.id}`)
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err instanceof ApiFailure ? err.message : "Could not load that resume."));
    return () => {
      alive = false;
    };
  }, [params.id, nonce]);

  async function downloadPdf() {
    if (!data) return;
    try {
      const res = await fetch(`/api/v1/resumes/${data.resume.id}/export`, {
        credentials: "include",
        headers: { "x-pp-path": `/api/v1/resumes/${data.resume.id}/export` },
      });
      if (!res.ok) throw new Error("export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(data.resume.file_name || "resume").replace(/\.[^.]+$/, "")}-updated.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("Could not build the PDF. Try again.");
    }
  }

  async function setStatus(id: string, status: "accepted" | "kept") {
    setPending(id);
    try {
      await api.patch(`/suggestions/${id}`, { status });
      setData((prev) =>
        prev ? { ...prev, suggestions: prev.suggestions.map((s) => (s.id === id ? { ...s, status } : s)) } : prev,
      );
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not save that choice.");
    } finally {
      setPending(null);
    }
  }

  const accepted = new Map<string, string>();
  data?.suggestions.filter((s) => s.status === "accepted" && s.kind === "rewrite").forEach((s) => accepted.set(s.original, s.suggested));
  const claimByLine = new Map<string, Claim>();
  data?.claims.forEach((c) => claimByLine.set(c.text, c));

  const openSuggestions = data?.suggestions.filter((s) => s.status === "pending") ?? [];

  return (
    <AppShell
      title="Step 2 — Score & corrections"
      subtitle={data ? `${data.resume.file_name} • version ${data.resume.version}${data.resume.target_role ? ` • ${data.resume.target_role}` : ""}` : "Loading your parsed resume"}
      actions={<StepProgress current={2} compact />}
    >
      <div className="mb-6">
        <StepProgress current={2} />
      </div>

      {error && <ErrorNote message={error} onRetry={() => setNonce((n) => n + 1)} />}

      {!data ? (
        <div className="h-[220px] animate-pulse rounded-[10px] border border-border bg-muted/60" />
      ) : (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="flex items-center gap-6">
                <div>
                  <CardLabel>Resume score</CardLabel>
                  <p className="metric-value mt-1 text-[34px] leading-none">
                    {Math.round(data.resume.score)}
                    <span className="text-[15px] text-muted-foreground">/100</span>
                  </p>
                </div>
                <div className="hidden gap-6 sm:flex">
                  {Object.entries(data.resume.subscores).map(([key, value]) => (
                    <div key={key} className="w-[92px]">
                      <p className="text-[11px] capitalize text-muted-foreground">{key}</p>
                      <p className="metric-value mt-0.5 text-[13px]">{value}</p>
                      <Meter value={value} className="mt-1.5" />
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={downloadPdf}>
                  <Download size={15} strokeWidth={1.5} />
                  Download updated PDF
                </Button>
                <Link
                  href={`/interview/new?resume=${data.resume.id}${repo ? `&repo=${repo.id}` : ""}`}
                  className={buttonClass("primary")}
                >
                  Next: Start mock interview
                  <ArrowRight size={15} strokeWidth={1.5} />
                </Link>
              </div>
            </div>
            <div className="mt-4 border-t border-border pt-3">
              <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Interview on a project (optional)</p>
              <div className="mt-2">
                <RepoPicker value={repo} onChange={setRepo} />
              </div>
            </div>
            <p className="mt-4 border-t border-border pt-3 text-[12.5px] leading-relaxed text-muted-foreground">{data.resume.summary}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <NeutralBadge>{data.claims.length} claims extracted</NeutralBadge>
              <NeutralBadge>
                {openSuggestions.length} open correction{openSuggestions.length === 1 ? "" : "s"}
              </NeutralBadge>
              <NeutralBadge>Engine: {data.resume.engine}</NeutralBadge>
              {data.resume.pii?.emails || data.resume.pii?.phones ? (
                <NeutralBadge>
                  PII redacted: {data.resume.pii.emails ?? 0} email, {data.resume.pii.phones ?? 0} phone
                </NeutralBadge>
              ) : null}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.05fr_0.95fr]">
            <Card className="min-w-0">
              <CardLabel>Resume preview</CardLabel>
              <div className="mt-4 space-y-4 text-[13px] leading-relaxed">
                {data.sections.map((section, i) => (
                  <div key={`${section.section}-${i}`}>
                    {section.section !== "header" && (
                      <p className="mb-1.5 text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                        {section.heading || section.section}
                      </p>
                    )}
                    <ul className={cn(section.section === "header" && "space-y-0.5")}>
                      {section.lines.map((line, j) => {
                        const claim = claimByLine.get(line.text);
                        const display = accepted.get(line.text) ?? line.text;
                        return (
                          <li
                            key={j}
                            className={cn(
                              "rounded-[3px] px-1 py-0.5",
                              claim && "bg-muted/80 underline decoration-dotted decoration-1 underline-offset-4",
                            )}
                            title={claim ? `${claim.entity_type} claim • ${claim.defense_status}` : undefined}
                          >
                            {line.bullet && <span className="mr-1.5 text-muted-foreground">•</span>}
                            {display}
                            {accepted.has(line.text) && <span className="ml-1.5 text-[10.5px] text-[var(--status-strong-text)]">edited</span>}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
              <p className="mt-4 border-t border-border pt-3 text-[11.5px] text-muted-foreground">
                Highlighted lines are the claims an interviewer can press on. The exported PDF applies only the edits you accepted.
              </p>
            </Card>

            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <CardLabel>Line-by-line suggestions</CardLabel>
                <span className="metric-value text-[11px] text-muted-foreground">{data.suggestions.length} total</span>
              </div>

              {data.suggestions.length === 0 && (
                <Card>
                  <p className="text-[12.5px] text-muted-foreground">No wording problems found. Move on to the mock interview.</p>
                </Card>
              )}

              {data.suggestions.map((s) => (
                <Card key={s.id} className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">{s.section}</span>
                    {s.status !== "pending" && (
                      <span
                        className={cn(
                          "rounded-md px-2 py-0.5 text-[11px] font-medium",
                          s.status === "accepted"
                            ? "bg-[var(--status-strong-bg)] text-[var(--status-strong-text)]"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {s.status === "accepted" ? "Accepted" : "Kept original"}
                      </span>
                    )}
                  </div>

                  {s.kind === "rewrite" ? (
                    <>
                      <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground line-through decoration-border">{s.original}</p>
                      <p className="mt-1.5 text-[13.5px] leading-relaxed">{s.suggested}</p>
                    </>
                  ) : (
                    <>
                      <p className="mt-2 text-[13px] leading-relaxed">{s.original}</p>
                      <p className="mt-2 rounded-[8px] border border-dashed border-border px-2.5 py-2 text-[12px] leading-relaxed text-muted-foreground">
                        Needs your input: {s.reason}
                      </p>
                    </>
                  )}

                  {s.kind === "rewrite" && s.status === "pending" && <p className="mt-2 text-[11.5px] text-muted-foreground">{s.reason}</p>}

                  {s.status === "pending" && (
                    <div className="mt-3 flex items-center gap-2">
                      {s.kind === "rewrite" && (
                        <Button size="sm" onClick={() => setStatus(s.id, "accepted")} disabled={pending === s.id}>
                          {pending === s.id && <Loader2 size={13} className="animate-spin" strokeWidth={1.5} />}
                          Accept
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => setStatus(s.id, "kept")} disabled={pending === s.id}>
                        {s.kind === "rewrite" ? "Keep original" : "Mark as noted"}
                      </Button>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          </div>

          <Card>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <CardLabel>What holds up</CardLabel>
                <ul className="mt-2 space-y-1.5 text-[12.5px] text-muted-foreground">
                  {data.resume.strengths.length ? data.resume.strengths.map((s) => <li key={s}>• {s}</li>) : <li>Nothing flagged yet.</li>}
                </ul>
              </div>
              <div>
                <CardLabel>What will be pressed</CardLabel>
                <ul className="mt-2 space-y-1.5 text-[12.5px] text-muted-foreground">
                  {data.resume.risks.length ? data.resume.risks.map((s) => <li key={s}>• {s}</li>) : <li>Nothing flagged yet.</li>}
                </ul>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-3">
              {data.claims
                .filter((c) => c.defense_status !== "Strong")
                .slice(0, 8)
                .map((c) => (
                  <StatusBadge key={c.id} status={c.defense_status} confidence={c.confidence_score} />
                ))}
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
