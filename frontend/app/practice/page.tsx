"use client";

import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";

export default function PracticePage() {
  return (
    <AppShell title="Practice" subtitle="Topic quizzes and a one-minute self-introduction">
      <Card>
        <CardLabel>Phase 2</CardLabel>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
          Quizzes are not built yet. In Phase 2 this page turns your weakest claims into timed topic quizzes, then sends a weak topic back
          to a quiz, a short video and a re-test.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/interview" className={buttonClass("secondary", "sm")}>
            Practise with a mock interview instead
          </Link>
        </div>
      </Card>
    </AppShell>
  );
}
