"use client";

import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";

export default function RoadmapPage() {
  return (
    <AppShell title="Roadmap" subtitle="A weekly plan for your target role">
      <Card>
        <CardLabel>Phase 2</CardLabel>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
          The weekly roadmap is not built yet. Phase 2 orders your missing skills by dependency, matches free courses and short videos to
          each topic, and slots them into weeks around your semester.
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
