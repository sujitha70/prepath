"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, Building2, MapPin, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { NeutralBadge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { api, ApiFailure } from "@/lib/api";
import { cn } from "@/lib/utils";

type Job = {
  id: string;
  source: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  job_type: string | null;
  match: number;
  matched_skills: string[];
  missing_skills: string[];
  shaky_skills: string[];
  why: string;
  apply_url: string;
  posted_at: string | null;
  risk_flag: boolean;
  risk_probability: number | null;
  risk_tokens: string | null;
  tracked_status: string | null;
};

type JobsPayload = {
  jobs: Job[];
  count: number;
  sources: { used: string[]; healthy: string[]; failed: Record<string, string>; note: string };
  matching: string;
  has_resume: boolean;
  target_role: string;
  tracked: Record<string, number>;
};

const STATUS_LABEL: Record<string, string> = {
  saved: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
};

const SOURCE_LABEL: Record<string, string> = {
  remotive: "Remotive",
  arbeitnow: "Arbeitnow",
  jobicy: "Jobicy",
  remoteok: "Remote OK",
};

export default function JobsPage() {
  const [data, setData] = useState<JobsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minMatch, setMinMatch] = useState(0);
  const [hideFlagged, setHideFlagged] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const payload = await api.get(`/jobs${refresh ? "?refresh=1" : ""}`);
      setData(payload);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not load jobs. Retry in a moment.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  async function track(jobId: string, status: string) {
    setBusy(jobId);
    try {
      await api.post(`/jobs/${jobId}/track`, { status });
      setData((prev) =>
        prev
          ? {
              ...prev,
              jobs: prev.jobs.map((job) => (job.id === jobId ? { ...job, tracked_status: status } : job)),
              tracked: {
                ...prev.tracked,
                [status]: (prev.tracked[status] ?? 0) + 1,
                ...(prev.jobs.find((j) => j.id === jobId)?.tracked_status
                  ? { [prev.jobs.find((j) => j.id === jobId)!.tracked_status as string]: Math.max(0, (prev.tracked[prev.jobs.find((j) => j.id === jobId)!.tracked_status as string] ?? 1) - 1) }
                  : {}),
              },
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not save that job.");
    } finally {
      setBusy(null);
    }
  }

  const visible = useMemo(() => {
    if (!data) return [];
    return data.jobs.filter((job) => job.match >= minMatch && (!hideFlagged || !job.risk_flag));
  }, [data, minMatch, hideFlagged]);

  const allFailed = data ? data.sources.healthy.length === 0 && Object.keys(data.sources.failed).length > 0 : false;

  return (
    <AppShell title="Jobs" subtitle="Real listings, matched against the claims on your resume">
      <Card className="mb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardLabel>Sources</CardLabel>
            <p className="mt-1 text-[13px] text-muted-foreground">{data?.sources.note ?? "Fetching listings from Remotive, Arbeitnow, Jobicy and Remote OK."}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {(data?.sources.used ?? []).map((source) => {
                const failed = data?.sources.failed?.[source];
                return (
                  <span
                    key={source}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[11.5px]",
                      failed ? "border-[var(--status-risk-text)] text-[var(--status-risk-text)]" : "border-border text-muted-foreground",
                    )}
                    title={failed ? `This source did not answer (${failed})` : "Answered"}
                  >
                    {SOURCE_LABEL[source] ?? source}
                    {failed ? " · down" : ""}
                  </span>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <NeutralBadge>{data?.tracked?.saved ?? 0} saved</NeutralBadge>
            <Link href="/tracker" className={buttonClass("secondary", "sm")}>
              Open tracker
            </Link>
            <Button size="sm" onClick={() => load(true)} disabled={refreshing}>
              <RefreshCw size={13} strokeWidth={1.5} className={cn(refreshing && "animate-spin")} />
              {refreshing ? "Refreshing" : "Refresh listings"}
            </Button>
          </div>
        </div>
        <p className="mt-3 border-t border-border pt-3 text-[11.5px] leading-relaxed text-muted-foreground">{data?.matching ?? ""}</p>
      </Card>

      {error && (
        <p className="mb-4 rounded-[8px] border border-border bg-[var(--status-risk-bg)] px-3 py-2 text-[12.5px] text-[var(--status-risk-text)]">
          {error}{" "}
          <button type="button" onClick={() => load(false)} className="underline">
            Retry
          </button>
        </p>
      )}

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((row) => (
            <Card key={row} className="animate-pulse">
              <div className="h-3 w-24 rounded bg-muted" />
              <div className="mt-3 h-4 w-2/3 rounded bg-muted" />
              <div className="mt-2 h-3 w-1/3 rounded bg-muted" />
              <div className="mt-4 flex gap-2">
                <div className="h-5 w-16 rounded bg-muted" />
                <div className="h-5 w-20 rounded bg-muted" />
                <div className="h-5 w-14 rounded bg-muted" />
              </div>
            </Card>
          ))}
        </div>
      ) : allFailed ? (
        <Card>
          <CardLabel>No listings right now</CardLabel>
          <p className="mt-2 text-[13px] text-muted-foreground">
            All four job APIs failed to answer. That is on their side, not yours. Try again in a minute.
          </p>
          <Button size="sm" className="mt-3" onClick={() => load(true)}>
            Try again
          </Button>
        </Card>
      ) : !data?.has_resume ? (
        <Card>
          <CardLabel>Score a resume first</CardLabel>
          <p className="mt-2 text-[13px] text-muted-foreground">Matching runs against your own claims, so it needs a resume.</p>
          <Link href="/start" className={buttonClass("primary", "sm", "mt-3")}>
            Upload a resume
          </Link>
        </Card>
      ) : visible.length === 0 ? (
        <Card>
          <CardLabel>Nothing matches those filters</CardLabel>
          <p className="mt-2 text-[13px] text-muted-foreground">
            {data.jobs.length} listings are loaded, but none pass the filters below. Loosen them to see the rest.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {visible.map((job) => (
            <Card key={job.id} className="p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="metric-value text-[15px]">{job.match}%</span>
                    <span className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground">match</span>
                    {job.risk_flag && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--status-risk-bg)] px-2 py-0.5 text-[11px] text-[var(--status-risk-text)]">
                        <AlertTriangle size={11} strokeWidth={2} />
                        Possible fee scam
                      </span>
                    )}
                    {job.tracked_status && <NeutralBadge>{STATUS_LABEL[job.tracked_status] ?? job.tracked_status}</NeutralBadge>}
                  </div>
                  <h2 className="mt-1 font-[family-name:var(--font-heading)] text-[15.5px] font-semibold leading-snug">{job.title}</h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Building2 size={12} strokeWidth={1.5} />
                      {job.company}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} strokeWidth={1.5} />
                      {job.location || (job.remote ? "Remote" : "Not stated")}
                    </span>
                    <span>via {SOURCE_LABEL[job.source] ?? job.source}</span>
                    {job.posted_at && <span>posted {String(job.posted_at).slice(0, 10)}</span>}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <a href={job.apply_url} target="_blank" rel="noreferrer noopener" className={buttonClass("secondary", "sm")}>
                    Open listing
                    <ArrowUpRight size={12} strokeWidth={1.5} />
                  </a>
                  <Button size="sm" variant={job.tracked_status ? "ghost" : "primary"} onClick={() => track(job.id, job.tracked_status === "saved" ? "applied" : "saved")} disabled={busy === job.id}>
                    {job.tracked_status === "saved" ? "Mark applied" : job.tracked_status ? "Tracked" : "Save"}
                  </Button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {job.matched_skills.slice(0, 6).map((skill) => (
                  <span key={`m-${skill}`} className="rounded-md bg-[var(--status-strong-bg)] px-2 py-0.5 text-[11.5px] text-[var(--status-strong-text)]">
                    {skill}
                  </span>
                ))}
                {job.shaky_skills.slice(0, 4).map((skill) => (
                  <span key={`s-${skill}`} className="rounded-md bg-[var(--status-shaky-bg)] px-2 py-0.5 text-[11.5px] text-[var(--status-shaky-text)]">
                    {skill} · shaky claim
                  </span>
                ))}
                {job.missing_skills.slice(0, 4).map((skill) => (
                  <span key={`x-${skill}`} className="rounded-md border border-dashed border-border px-2 py-0.5 text-[11.5px] text-muted-foreground">
                    {skill} · missing
                  </span>
                ))}
              </div>

              <p className="mt-2 text-[12.5px] text-muted-foreground">{job.why}</p>

              {job.risk_flag && (
                <p className="mt-2 rounded-[8px] border border-border bg-[var(--status-risk-bg)] px-3 py-2 text-[12px] text-[var(--status-risk-text)]">
                  This posting contains phrases that often signal a fee or a training funnel ({String(job.risk_tokens ?? "").replace(/[[\]'"]/g, "").slice(0, 120)}). Never pay to apply. Verify the company before you reply.
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setOpen(open === job.id ? null : job.id)} className="text-[12px] text-[var(--accent)] hover:underline">
                  {open === job.id ? "Hide skill gap" : "Show skill gap"}
                </button>
                {job.missing_skills.length > 0 && (
                  <Link href={`/practice?topic=${encodeURIComponent(job.missing_skills[0])}`} className="text-[12px] text-muted-foreground hover:text-foreground">
                    Practise {job.missing_skills[0]}
                  </Link>
                )}
              </div>

              {open === job.id && (
                <div className="mt-3 grid gap-3 border-t border-border pt-3 md:grid-cols-3">
                  <div>
                    <CardLabel>You can defend</CardLabel>
                    <p className="mt-1 text-[12.5px] text-muted-foreground">{job.matched_skills.length ? job.matched_skills.join(", ") : "Nothing from this listing yet."}</p>
                  </div>
                  <div>
                    <CardLabel>Missing</CardLabel>
                    <p className="mt-1 text-[12.5px] text-muted-foreground">{job.missing_skills.length ? job.missing_skills.join(", ") : "None named."}</p>
                  </div>
                  <div>
                    <CardLabel>Shaky claims to fix</CardLabel>
                    <p className="mt-1 text-[12.5px] text-muted-foreground">{job.shaky_skills.length ? job.shaky_skills.join(", ") : "None named."}</p>
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Card className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardLabel>Filters</CardLabel>
            <p className="mt-1 text-[12px] text-muted-foreground">
              {visible.length} of {data?.jobs.length ?? 0} listings shown.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
              Minimum match
              <input type="range" min={0} max={80} step={10} value={minMatch} onChange={(e) => setMinMatch(Number(e.target.value))} className="accent-[var(--primary)]" />
              <span className="metric-value text-foreground">{minMatch}%</span>
            </label>
            <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
              <input type="checkbox" checked={hideFlagged} onChange={(e) => setHideFlagged(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
              Hide possible scams
            </label>
          </div>
        </div>
      </Card>
    </AppShell>
  );
}
