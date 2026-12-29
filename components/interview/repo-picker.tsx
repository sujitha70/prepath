"use client";

import { useEffect, useState } from "react";
import { Github, Loader2, X } from "lucide-react";
import { api, ApiFailure } from "@/lib/api";

type Repo = {
  id: string;
  full_name: string;
  language: string | null;
  file_count: number;
  files: { path: string }[];
  profile?: { summary?: string; stack?: string[] };
  engine?: string;
  degraded?: boolean;
};

// Optional step before an interview: ground three of the eight questions in a
// public repository. GitHub's public API is read-only and needs no token.
export function RepoPicker({ value, onChange }: { value: Repo | null; onChange: (repo: Repo | null) => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Repo[]>([]);

  useEffect(() => {
    api
      .get("/repos")
      .then((res) => setSaved(res.repos ?? []))
      .catch(() => setSaved([]));
  }, []);

  async function index() {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post("/repos", { url: url.trim() });
      onChange(res.repo);
      setUrl("");
      setSaved((prev) => [res.repo, ...prev.filter((r) => r.id !== res.repo.id)]);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not read that repository.");
    } finally {
      setBusy(false);
    }
  }

  if (value) {
    return (
      <div className="rounded-[10px] border border-border bg-muted/40 p-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[12.5px] font-medium">
              <Github size={13} strokeWidth={1.5} />
              {value.full_name}
            </p>
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              {value.language ?? "unknown language"} · {value.file_count} files ·{" "}
              {value.files.length} read: {value.files.map((f) => f.path.split("/").pop()).join(", ")}
            </p>
            {value.profile?.stack?.length ? (
              <p className="mt-1 text-[11.5px] text-muted-foreground">Stack seen in the code: {value.profile.stack.slice(0, 5).join(", ")}</p>
            ) : null}
            <p className="mt-1 text-[11px] text-muted-foreground">
              Three of the eight questions will be about this code. Engine: {value.degraded ? "offline file summary (no model available)" : value.engine}
            </p>
          </div>
          <button type="button" onClick={() => onChange(null)} className="rounded-[8px] p-1 text-muted-foreground hover:bg-muted" aria-label="Remove repository">
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              index();
            }
          }}
          placeholder="https://github.com/you/project"
          aria-label="Public GitHub repository URL"
          className="min-w-0 flex-1 rounded-[10px] border border-border bg-background px-3 py-2 text-[13px] outline-none focus-visible:border-[var(--accent)]"
        />
        <button
          type="button"
          onClick={index}
          disabled={busy || !url.trim()}
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-border px-3 py-2 text-[12.5px] hover:bg-muted disabled:opacity-50"
        >
          {busy ? <Loader2 size={13} className="animate-spin" strokeWidth={1.5} /> : <Github size={13} strokeWidth={1.5} />}
          {busy ? "Reading code…" : "Read repository"}
        </button>
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
        Optional. Public repositories only, read with GitHub&apos;s public API and no token. PrepPath keeps the file list and a few real files, never your whole repo.
      </p>
      {!!saved.length && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {saved.slice(0, 4).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onChange(r)}
              className="rounded-full border border-border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:text-foreground"
            >
              {r.full_name}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-[11.5px] text-[var(--status-risk-text)]">{error}</p>}
    </div>
  );
}
