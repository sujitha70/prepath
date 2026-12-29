"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell, useSession } from "@/components/layout/app-shell";
import { Card, CardLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { api, ApiFailure } from "@/lib/api";
import { formatDate } from "@/lib/utils";

type ResumeRow = { id: string; file_name: string; score: number; version: number; created_at: string };

export default function SettingsPage() {
  const router = useRouter();
  const { user } = useSession();
  const [name, setName] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [gradYear, setGradYear] = useState("");
  const [resumes, setResumes] = useState<ResumeRow[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name ?? "");
    setTargetRole(user.target_role ?? "");
    api.get("/resumes").then((res) => setResumes(res.resumes ?? [])).catch(() => {});
  }, [user]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.patch("/me", {
        name: name || null,
        target_role: targetRole || null,
        grad_year: gradYear ? Number(gradYear) : null,
      });
      setNotice("Profile saved.");
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not save your profile.");
    }
  }

  async function deleteResume(id: string) {
    setBusy(true);
    try {
      await api.del(`/resumes/${id}`);
      setResumes((prev) => prev.filter((r) => r.id !== id));
      setNotice("Resume deleted, along with its claims and suggestions.");
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not delete that resume.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    setBusy(true);
    try {
      await api.del("/me");
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Could not delete your account.");
      setBusy(false);
    }
  }

  async function signOut() {
    await api.post("/auth/logout").catch(() => {});
    router.replace("/login");
  }

  return (
    <AppShell title="Settings" subtitle="Profile, target role and privacy controls">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardLabel>Profile</CardLabel>
          <form onSubmit={save} className="mt-3 space-y-3.5">
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" value={user?.email ?? ""} disabled />
            </div>
            <div>
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
            </div>
            <div>
              <Label htmlFor="role">Target role</Label>
              <Input id="role" value={targetRole} onChange={(e) => setTargetRole(e.target.value)} placeholder="AI/ML Intern" />
            </div>
            <div>
              <Label htmlFor="grad">Graduation year</Label>
              <Input id="grad" inputMode="numeric" value={gradYear} onChange={(e) => setGradYear(e.target.value)} placeholder="2028" />
            </div>
            {notice && <p className="text-[12.5px] text-[var(--status-strong-text)]">{notice}</p>}
            {error && <p className="text-[12.5px] text-[var(--status-risk-text)]">{error}</p>}
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm">
                Save profile
              </Button>
              <Button type="button" size="sm" variant="secondary" onClick={signOut}>
                Sign out
              </Button>
            </div>
          </form>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardLabel>Your resumes</CardLabel>
            {resumes.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-muted-foreground">No resume stored.</p>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {resumes.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px]">{r.file_name}</p>
                      <p className="text-[11.5px] text-muted-foreground">
                        v{r.version} • {formatDate(r.created_at)} • score {Math.round(r.score)}
                      </p>
                    </div>
                    <Button size="sm" variant="danger" onClick={() => deleteResume(r.id)} disabled={busy}>
                      Delete
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[11.5px] text-muted-foreground">
              Deleting a resume removes its parsed text, claims and suggestions. Interview answers stay in your reports.
            </p>
          </Card>

          <Card>
            <CardLabel>Delete account</CardLabel>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
              Removes your account, resumes, parsed claims, interviews and answers. This cannot be undone.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <div>
                <Label htmlFor="confirm">Type DELETE to confirm</Label>
                <Input id="confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="DELETE" />
              </div>
              <Button variant="danger" onClick={deleteAccount} disabled={confirmText !== "DELETE" || busy}>
                Delete account
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
