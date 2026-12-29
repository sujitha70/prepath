"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { api, ApiFailure } from "@/lib/api";
import Link from "next/link";

function Starter() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    async function start() {
      try {
        let resumeId = params.get("resume");
        if (!resumeId) {
          const list = await api.get("/resumes");
          resumeId = list.resumes?.[0]?.id ?? null;
        }
        if (!resumeId) {
          router.replace("/start");
          return;
        }
        const repoId = params.get("repo");
        const res = await api.post("/interviews", { resume_id: resumeId, repo_id: repoId || undefined });
        router.replace(`/interview/${res.interview.id}`);
      } catch (err) {
        setError(err instanceof ApiFailure ? err.message : "Could not start the interview.");
      }
    }
    start();
  }, [params, router]);

  if (error) {
    return (
      <Card>
        <p className="text-[13px] text-[var(--status-risk-text)]">{error}</p>
        <div className="mt-4 flex gap-2">
          <Link href="/dashboard" className={buttonClass("secondary", "sm")}>
            Back to overview
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-[640px] space-y-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[72px] animate-pulse rounded-[10px] border border-border bg-muted/60" />
      ))}
      <p className="text-center text-[12.5px] text-muted-foreground">Reading your claims and drafting questions…</p>
    </div>
  );
}

export default function NewInterviewPage() {
  return (
    <AppShell title="Starting your mock interview" subtitle="Building eight questions from your own claims">
      <Suspense fallback={<div className="h-[180px] animate-pulse rounded-[10px] border border-border bg-muted/60" />}>
        <Starter />
      </Suspense>
    </AppShell>
  );
}
