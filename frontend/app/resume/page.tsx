"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { api } from "@/lib/api";
import Link from "next/link";

export default function ResumeIndex() {
  const router = useRouter();
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    api
      .get("/resumes")
      .then((res) => {
        if (res.resumes?.length) router.replace(`/resume/${res.resumes[0].id}`);
        else setEmpty(true);
      })
      .catch(() => setEmpty(true));
  }, [router]);

  return (
    <AppShell title="Resume" subtitle="Your latest parsed version">
      {empty ? (
        <Card>
          <p className="text-[13px] text-muted-foreground">
            No resume yet.{" "}
            <Link href="/start" className="text-[var(--accent)] hover:underline">
              Upload one to start Step 1
            </Link>
            .
          </p>
        </Card>
      ) : (
        <div className="h-[180px] animate-pulse rounded-[10px] border border-border bg-muted/60" />
      )}
    </AppShell>
  );
}
