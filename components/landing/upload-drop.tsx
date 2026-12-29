"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, FileUp } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { stashFile } from "@/lib/pending-file";
import { ACCEPT, MAX_BYTES, prepareFile } from "@/lib/image";
import { cn } from "@/lib/utils";

export function UploadDrop() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function accept(file: File | undefined | null) {
    if (!file) return;
    if (!/\.(pdf|docx|jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
      setError("Use a PDF, DOCX, or a photo/screenshot (JPG, PNG, HEIC).");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("That file is over 5 MB. Compress it, or retake the photo at a smaller size.");
      return;
    }
    setError(null);
    setPicked(file.name);
    // Fallback path only: if someone drops a file anyway, park it so sign-in
    // cannot lose it, then still send them through sign-in first.
    await stashFile(await prepareFile(file));
    router.push("/login?next=%2Fstart&reason=upload");
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          accept(e.dataTransfer.files?.[0]);
        }}
        onClick={() => router.push("/login?next=%2Fstart&reason=upload")}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && router.push("/login?next=%2Fstart&reason=upload")}
        role="button"
        tabIndex={0}
        className={cn(
          "flex cursor-pointer items-center gap-3 rounded-[10px] border border-dashed px-3 py-2.5 transition-colors duration-150",
          dragging ? "border-[var(--ring)] bg-muted" : "border-border hover:bg-muted/60",
        )}
      >
        <FileUp size={15} strokeWidth={1.5} className="text-muted-foreground" />
        <span className="text-[13px] text-muted-foreground">
          {picked ? picked : dragging ? "Drop it, then sign in" : "Sign in first, then drop your resume, a photo or a screenshot"}
        </span>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => accept(e.target.files?.[0])}
        />
      </div>
      {error && <p className="mt-2 text-[12px] text-[var(--status-risk-text)]">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => router.push("/login?next=%2Fstart&reason=upload")} className={buttonClass("primary")}>
          Upload your resume
          <ArrowRight size={15} strokeWidth={1.5} />
        </button>
        <span className="text-[12.5px] text-muted-foreground">
          Free, no card. One account keeps your resume, scores and reports together.
        </span>
      </div>
    </div>
  );
}
