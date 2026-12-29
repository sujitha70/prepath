"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2 } from "lucide-react";
import { AppShell, useSession } from "@/components/layout/app-shell";
import { StepProgress } from "@/components/ui/steps";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { api, ApiFailure } from "@/lib/api";
import { clearFile, peekFile } from "@/lib/pending-file";
import { ACCEPT, MAX_BYTES, isImage, prepareFile } from "@/lib/image";
import { cn } from "@/lib/utils";

const PIPELINE = ["Redacting PII", "Extracting claims (NER)", "Computing baseline score"];

export default function StartPage() {
  const router = useRouter();
  const { user, loading } = useSession();
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0] ?? null;
  const [targetRole, setTargetRole] = useState("");
  const [consent, setConsent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [recovered, setRecovered] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // A file chosen on the landing page (before sign-in) is picked up here.
  useEffect(() => {
    let alive = true;
    peekFile().then((pending) => {
      if (!alive || !pending) return;
      setFiles((current) => (current.length ? current : [pending]));
      setRecovered(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (user?.target_role && !targetRole) setTargetRole(user.target_role);
  }, [user, targetRole]);

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setStage((s) => (s < PIPELINE.length - 1 ? s + 1 : s)), 1600);
    return () => clearInterval(timer);
  }, [busy]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (dropped.length) chooseFiles(dropped);
  }, []);

  async function chooseFiles(incoming: File[]) {
    setError(null);
    const prepared: File[] = [];
    for (const item of incoming.slice(0, 6)) prepared.push(await prepareFile(item));
    setFiles(prepared);
  }

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Choose a PDF or DOCX first.");
      return;
    }
    // Check before sending: an oversized body comes back as a bare 413, which used
    // to reach the page as "Request failed."
    const okTypes = /\.(pdf|docx|jpe?g|png|webp|heic|heif)$/i;
    const bad = files.find((f) => !okTypes.test(f.name));
    if (bad) {
      setError(`${bad.name} is not a supported file. Use PDF, DOCX, JPG, PNG or HEIC.`);
      return;
    }
    const big = files.find((f) => f.size > MAX_BYTES);
    if (big) {
      setError(`${big.name} is ${(big.size / (1024 * 1024)).toFixed(1)} MB. The limit is 5 MB per file.`);
      return;
    }
    setError(null);
    setBusy(true);
    setStage(0);
    const form = new FormData();
    form.append("file", file);
    for (const extra of files.slice(1)) form.append("extra", extra);
    form.append("target_role", targetRole);
    form.append("consent", String(consent));
    try {
      const res = await api.upload("/resumes", form);
      await clearFile();
      router.push(`/resume/${res.resume.id}`);
    } catch (err) {
      const message =
        err instanceof ApiFailure
          ? err.status === 413
            ? "That file is over the 5 MB upload limit. Compress it or export a smaller PDF."
            : err.message
          : "Upload failed. Try again.";
      setError(message);
      setBusy(false);
      setStage(-1);
    }
  }

  return (
    <AppShell
      title="Step 1 — Upload your resume"
      subtitle="Target role shapes the score. Consent is required before any parsing."
      actions={<StepProgress current={1} compact />}
    >
      <div className="mb-6">
        <StepProgress current={1} />
      </div>

      <div className="mx-auto max-w-[640px]">
        <form onSubmit={upload} className="surface-card p-6 md:p-8">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center rounded-[10px] border border-dashed px-6 py-12 text-center transition-colors duration-150",
              dragging ? "border-[var(--ring)] bg-muted" : "border-border hover:bg-muted/50",
            )}
          >
            <FileUp size={22} strokeWidth={1.5} className="text-muted-foreground" />
            <p className="mt-3 text-[14px] font-medium">
              {file ? (files.length > 1 ? `${files.length} pages: ${file.name} +${files.length - 1}` : file.name) : "Drop your resume here"}
            </p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {file
                ? `${(file.size / 1024).toFixed(0)} KB${files.length > 1 ? " (first page)" : ""}${isImage(file) ? " · read with the vision model" : ""}`
                : "PDF, DOCX, or a photo/screenshot (JPG, PNG, HEIC). Up to 5 MB per file, 6 pages."}
            </p>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              multiple
              className="hidden"
              onChange={(e) => chooseFiles(Array.from(e.target.files ?? []))}
            />
          </div>

          <div className="mt-6">
            <Label htmlFor="role">Target role</Label>
            <Input id="role" value={targetRole} onChange={(e) => setTargetRole(e.target.value)} placeholder="AI/ML Intern, Backend Developer, Data Analyst" />
          </div>

          <label className="mt-5 flex items-start gap-2.5 text-[12.5px] leading-relaxed text-muted-foreground">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--primary)]" />
            <span>
              I agree to PrepPath parsing this resume. Phone numbers and email addresses are redacted before the text reaches a model, and
              the file stays private to my account.
            </span>
          </label>

          {recovered && file && (
            <p className="mt-3 rounded-[8px] border border-dashed border-border px-3 py-2 text-[12.5px] text-muted-foreground">
              We kept the resume you picked before signing in: <span className="text-foreground">{file.name}</span>. Add a target role,
              tick the consent box and score it.
            </p>
          )}

          {busy && (
            <ol className="mt-5 space-y-1.5 text-[12.5px]">
              {PIPELINE.map((label, i) => (
                <li key={label} className={cn("flex items-center gap-2", i <= stage ? "text-foreground" : "text-muted-foreground/60")}>
                  {i === stage ? <Loader2 size={13} className="animate-spin" strokeWidth={1.5} /> : <span className="h-3 w-3 rounded-full border border-border" />}
                  {label}
                </li>
              ))}
            </ol>
          )}

          {error && (
            <p className="mt-4 rounded-[8px] border border-border bg-[var(--status-risk-bg)] px-3 py-2 text-[12.5px] text-[var(--status-risk-text)]">{error}</p>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[12px] text-muted-foreground">
              {loading ? "Loading your account..." : "One resume per version. You can replace it later."}
            </span>
            <Button type="submit" disabled={busy || !file || !consent}>
              {busy ? "Parsing..." : "Score my resume"}
            </Button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
