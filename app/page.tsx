import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { UploadDrop } from "@/components/landing/upload-drop";

const STEPS = [
  { n: "01", title: "Upload", body: "PDF, DOCX, or a photo. PII is stripped before any model sees the text." },
  { n: "02", title: "Score & correct", body: "Claims extracted line by line, with a 0-100 score and fixes you accept one at a time." },
  { n: "03", title: "Mock interview", body: "Eight questions built from your own claims, with follow-ups where you go thin." },
  { n: "04", title: "Feedback", body: "Four-axis rubric, defense status per claim, and a stronger phrasing to practise." },
];

export default function Landing() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-[1120px] items-center justify-between px-5 py-5 md:px-8">
        <span className="font-editorial text-[22px] leading-none">PrepPath</span>
        <div className="flex items-center gap-5">
          <Link href="/login" className="text-[13.5px] text-muted-foreground hover:text-foreground">
            Sign in
          </Link>
          <Link href="/start" className={buttonClass("primary", "sm")}>
            Start free
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] px-5 pb-20 md:px-8">
        <section className="grid items-start gap-12 border-b border-border pb-14 pt-8 md:grid-cols-[1.05fr_0.95fr] md:gap-16 md:pt-14">
          <div>
            <h1 className="font-editorial text-[40px] leading-[1.05] tracking-tight md:text-[56px]">
              Can you defend every line of your resume?
            </h1>
            <p className="mt-5 max-w-[46ch] text-[15.5px] leading-relaxed text-muted-foreground">
              PrepPath extracts the claims a recruiter will actually question, scores the resume that carries them, and
              interviews you on those exact lines until each one holds up.
            </p>

            <div className="mt-8 surface-card p-6">
              <UploadDrop />
              <p className="mt-2 text-[12px] text-muted-foreground">PDF, DOCX, or a photo of the page. Up to 5 MB.</p>
            </div>

            <ul className="mt-6 grid gap-2 text-[13px] text-muted-foreground">
              <li className="flex items-center gap-2">
                <Check size={14} strokeWidth={1.5} className="text-[var(--status-strong-text)]" />
                No card. Three mock interviews a day on the free tier.
              </li>
              <li className="flex items-center gap-2">
                <Check size={14} strokeWidth={1.5} className="text-[var(--status-strong-text)]" />
                Scores are practice guidance, never a hiring prediction.
              </li>
            </ul>
          </div>

          <div className="surface-card p-6">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">What happens to your file</p>
            <ul className="mt-4 space-y-3 text-[13.5px] leading-relaxed">
              <li className="flex gap-2.5">
                <span className="metric-value text-[12px] text-muted-foreground">01</span>
                <span>Phone and email are stripped before any model reads the text.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="metric-value text-[12px] text-muted-foreground">02</span>
                <span>Every line that makes a claim is pulled out and scored, not summarised away.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="metric-value text-[12px] text-muted-foreground">03</span>
                <span>Corrections only reword what you wrote. Nothing is invented, no metric appears from nowhere.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="metric-value text-[12px] text-muted-foreground">04</span>
                <span>Your resume stays private to your account and you can delete it from Settings at any time.</span>
              </li>
            </ul>
            <div className="mt-5 border-t border-border pt-4 text-[12px] text-muted-foreground">
              Photos and screenshots work too: the page is read with the vision model, then treated exactly like a PDF.
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-6 pt-12 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step) => (
            <div key={step.n} className="border-t border-border pt-4">
              <span className="metric-value text-[12px] text-muted-foreground">{step.n}</span>
              <h2 className="mt-2 font-[family-name:var(--font-heading)] text-[15px] font-semibold">{step.title}</h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{step.body}</p>
            </div>
          ))}
        </section>

        <footer className="mt-16 border-t border-border pt-5 text-[12px] text-muted-foreground">
          Scores are practice guidance calibrated on rubric datasets, not hiring predictions.
        </footer>
      </main>
    </div>
  );
}
