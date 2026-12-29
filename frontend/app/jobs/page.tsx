"use client";

import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";

export default function JobsPage() {
  return (
    <AppShell title="Jobs" subtitle="Semantic job matching and skill-gap diagnostics">
      <Card>
        <CardLabel>Phase 3</CardLabel>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
          Job matching is not built yet. Phase 3 adds a bi-encoder match percentage per posting, a cross-encoder skill gap, a scam-risk
          warning on suspicious listings, and a tracker tied to each match.
        </p>
        <p className="mt-3 text-[12.5px] text-muted-foreground">
          Spec rule: the Jobs step highlights at a readiness score of 60, but the sidebar stays open so nobody is blocked from applying.
        </p>
        <div className="mt-4">
          <Link href="/dashboard" className={buttonClass("secondary", "sm")}>
            Back to overview
          </Link>
        </div>
      </Card>
    </AppShell>
  );
}
