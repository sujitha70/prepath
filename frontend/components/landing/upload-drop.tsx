"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, FileUp } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { stashFile } from "@/lib/pending-file";
import { cn } from "@/lib/utils";

export function UploadDrop() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function accept(file: File | undefined | null) {
    if (!file) return;
    const name = file.name.toLowerCase();
    if (!name.endsWith(".pdf") && !name.endsWith(".docx")) {
      setError("That is not a PDF or DOCX. Choose one of those.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("That file is over 5 MB. Compress it or export a smaller PDF.");
      return;
    }
    setError(null);
    setPicked(file.name);
    // Park the file so sign-in cannot lose it; /start picks it up.
    await stashFile(file);
    router.push("/start");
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
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        className={cn(
          "flex cursor-pointer items-center gap-3 rounded-[10px] border border-dashed px-3 py-2.5 transition-colors duration-150",
          dragging ? "border-[var(--ring)] bg-muted" : "border-border hover:bg-muted/60",
        )}
      >
        <FileUp size={15} strokeWidth={1.5} className="text-muted-foreground" />
        <span className="text-[13px] text-muted-foreground">
          {picked ? picked : dragging ? "Drop it" : "Drop your resume here, or click to choose"}
        </span>
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx"
          className="hidden"
          onChange={(e) => accept(e.target.files?.[0])}
        />
      </div>
      {error && <p className="mt-2 text-[12px] text-[var(--status-risk-text)]">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => inputRef.current?.click()} className={buttonClass("primary")}>
          Upload your resume
          <ArrowRight size={15} strokeWidth={1.5} />
        </button>
        <span className="text-[12.5px] text-muted-foreground">
          No card. Sign in after you pick the file and it stays with you.
        </span>
      </div>
    </div>
  );
}
