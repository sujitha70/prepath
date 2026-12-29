"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { api, ApiFailure } from "@/lib/api";

type Item = {
  id: string;
  status: string;
  created_at: string;
  job_id: string;
  title: string;
  company: string;
  apply_url: string;
  source: string;
  location: string;
};

const COLUMNS: { key: string; label: string; next?: string }[] = [
  { key: "saved", label: "Saved", next: "applied" },
  { key: "applied", label: "Applied", next: "interview" },
  { key: "interview", label: "Interview", next: "offer" },
  { key: "offer", label: "Offer" },
  { key: "rejected", label: "Rejected" },
];

export default function TrackerPage() {
  const [data, setData] = useState<{ items: Item[]; grouped: Record<string, Item[]>; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.get("/tracker"));
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not load your tracker.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function move(jobId: string, status: string) {
    setBusy(jobId);
    try {
      await api.post(`/jobs/${jobId}/track`, { status });
      await load();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not move that job.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell title="Tracker" subtitle="Every application you saved, and where it stands">
      {error && (
        <p className="mb-4 rounded-[8px] border border-border bg-[var(--status-risk-bg)] px-3 py-2 text-[12.5px] text-[var(--status-risk-text)]">
          {error}{" "}
          <button type="button" onClick={load} className="underline">
            Retry
          </button>
        </p>
      )}

      {!data ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="animate-pulse">
              <div className="h-3 w-16 rounded bg-muted" />
              <div className="mt-3 h-12 rounded bg-muted" />
            </Card>
          ))}
        </div>
      ) : data.total === 0 ? (
        <Card>
          <CardLabel>Nothing tracked yet</CardLabel>
          <p className="mt-2 text-[13px] text-muted-foreground">
            Save a listing on the Jobs page and it appears here. Nothing is applied on your behalf; this is your own record.
          </p>
          <Link href="/jobs" className={buttonClass("primary", "sm", "mt-3")}>
            Browse jobs
          </Link>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {COLUMNS.map((column) => {
            const items = data.grouped[column.key] ?? [];
            return (
              <Card key={column.key} className="p-4">
                <div className="flex items-baseline justify-between">
                  <CardLabel>{column.label}</CardLabel>
                  <span className="metric-value text-[11.5px] text-muted-foreground">{items.length}</span>
                </div>
                {items.length === 0 ? (
                  <p className="mt-2 text-[11.5px] text-muted-foreground">Empty</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {items.map((item) => (
                      <li key={item.id} className="rounded-[8px] border border-border p-2.5">
                        <p className="text-[12.5px] font-medium leading-snug">{item.title}</p>
                        <p className="mt-0.5 text-[11.5px] text-muted-foreground">{item.company}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <a href={item.apply_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11.5px] text-[var(--accent)] hover:underline">
                            Open
                            <ArrowUpRight size={11} strokeWidth={1.5} />
                          </a>
                          {column.next && (
                            <Button size="sm" variant="ghost" className="px-1.5 py-0.5 text-[11.5px]" onClick={() => move(item.job_id, column.next as string)} disabled={busy === item.job_id}>
                              Move to {column.next}
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
