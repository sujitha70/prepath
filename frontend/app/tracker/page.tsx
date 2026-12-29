"use client";

import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";

export default function TrackerPage() {
  return (
    <AppShell title="Tracker" subtitle="Saved, Applied, Interview, Offer, Rejected">
      <Card>
        <CardLabel>Phase 3</CardLabel>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
          The application tracker is not built yet. It ships with the Jobs step so each application keeps the match snapshot it was created
          from.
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
