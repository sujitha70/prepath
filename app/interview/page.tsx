"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { api } from "@/lib/api";
import Link from "next/link";

export default function InterviewIndex() {
  const router = useRouter();
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    api
      .get("/interviews")
      .then((res) => {
        const list = res.interviews ?? [];
        const inProgress = list.find((i: any) => i.status === "in_progress");
        if (inProgress) router.replace(`/interview/${inProgress.id}`);
        else if (list.length) router.replace(`/report/${list[0].id}`);
        else setEmpty(true);
      })
      .catch(() => setEmpty(true));
  }, [router]);

  return (
    <AppShell title="Interview" subtitle="Your latest mock session">
      {empty ? (
        <Card>
          <p className="text-[13px] text-muted-foreground">
            No interview yet.{" "}
            <Link href="/start" className="text-[var(--accent)] hover:underline">
              Upload a resume
            </Link>{" "}
            and the first session unlocks at Step 2.
          </p>
          <Link href="/dashboard" className={buttonClass("secondary", "sm", "mt-4")}>
            Back to overview
          </Link>
        </Card>
      ) : (
        <div className="h-[180px] animate-pulse rounded-[10px] border border-border bg-muted/60" />
      )}
    </AppShell>
  );
}
