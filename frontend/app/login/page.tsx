"use client";

import { useEffect, useState } from "react";
import { api, ApiFailure } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Wordmark } from "@/components/layout/app-shell";

type Mode = "signin" | "signup" | "forgot" | "reset";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setDevCode(null);
    try {
      const nextPath = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("next") : null;
      if (mode === "signin") {
        await api.post("/auth/login", { email, password });
        // Full navigation, not a soft route change: the session cookie has to be
        // committed before the protected route's middleware runs.
        window.location.assign(nextPath && nextPath.startsWith("/") ? nextPath : "/dashboard");
      } else if (mode === "signup") {
        await api.post("/auth/signup", { email, password, name });
        window.location.assign(nextPath && nextPath.startsWith("/") ? nextPath : "/start");
      } else if (mode === "forgot") {
        const res = await api.post("/auth/forgot", { email });
        setNotice(res.message || "If that email has an account, a reset code is on its way.");
        if (res.dev_code) setDevCode(res.dev_code);
        setMode("reset");
      } else {
        await api.post("/auth/reset", { email, code, new_password: newPassword });
        setNotice("Password updated. Sign in with your new password.");
        setMode("signin");
        setPassword("");
      }
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const [returningToStart, setReturningToStart] = useState(false);
  const [uploadReason, setUploadReason] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    setReturningToStart(params.get("next") === "/start");
    setUploadReason(params.get("reason") === "upload");
    if (params.get("mode") === "forgot") setMode("forgot");
  }, []);

  const heading =
    mode === "signin" ? "Sign in" : mode === "signup" ? "Create your account" : mode === "forgot" ? "Reset your password" : "Enter your reset code";

  return (
    <div className="flex min-h-screen items-center justify-center px-5 py-12">
      <div className="w-full max-w-[400px]">
        <div className="mb-8 text-center">
          <Wordmark />
        </div>
        <div className="surface-card p-7">
          <h1 className="font-editorial text-[26px] leading-tight">{heading}</h1>
          {returningToStart && (
            <p className="mt-2 rounded-[8px] border border-dashed border-border px-3 py-2 text-[12.5px] text-muted-foreground">
              {uploadReason
                ? "Sign in so your resume and scores stay on your account. You will land on the upload page next."
                : "The resume you picked is still here. Sign in and it will be waiting on the upload page."}
            </p>
          )}
          <p className="mt-1.5 text-[13px] text-muted-foreground">
            {mode === "signin" && "Email and password. Five wrong codes lock a reset attempt."}
            {mode === "signup" && "One account keeps your resume, interviews and reports together."}
            {mode === "forgot" && "We send a 6-digit code to your email. It expires in 10 minutes."}
            {mode === "reset" && "Paste the code from the email and choose a new password."}
          </p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode !== "reset" && (
              <div>
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@college.edu" />
              </div>
            )}
            {mode === "signup" && (
              <div>
                <Label htmlFor="name">Full name</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name as on the resume" />
              </div>
            )}
            {(mode === "signin" || mode === "signup") && (
              <div>
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </div>
            )}
            {mode === "reset" && (
              <>
                <div>
                  <Label htmlFor="reset-email">Email</Label>
                  <Input id="reset-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="code">6-digit code</Label>
                  <Input id="code" inputMode="numeric" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="000000" />
                </div>
                <div>
                  <Label htmlFor="new-password">New password</Label>
                  <Input
                    id="new-password"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                  />
                </div>
              </>
            )}

            {error && (
              <p className="rounded-[8px] border border-border bg-[var(--status-risk-bg)] px-3 py-2 text-[12.5px] text-[var(--status-risk-text)]">
                {error}
              </p>
            )}
            {notice && (
              <p className="rounded-[8px] border border-border bg-[var(--status-strong-bg)] px-3 py-2 text-[12.5px] text-[var(--status-strong-text)]">
                {notice}
              </p>
            )}
            {devCode && (
              <p className="rounded-[8px] border border-dashed border-border px-3 py-2 text-[12.5px] text-muted-foreground">
                Dev mode (no email provider configured yet): your code is{" "}
                <span className="metric-value text-foreground">{devCode}</span>
              </p>
            )}

            <Button type="submit" disabled={busy} className="w-full">
              {busy
                ? "Working..."
                : mode === "signin"
                  ? "Sign in"
                  : mode === "signup"
                    ? "Create account"
                    : mode === "forgot"
                      ? "Send reset code"
                      : "Update password"}
            </Button>
          </form>

          {mode !== "signup" && (
            <button
              type="button"
              disabled
              title="Google sign-in needs an OAuth client for this deployment. Use email and password."
              className="mt-3 w-full cursor-not-allowed rounded-[10px] border border-border bg-card px-4 py-2.5 text-[13.5px] text-muted-foreground"
            >
              Continue with Google (needs OAuth setup)
            </button>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
            {mode === "signin" ? (
              <>
                <button type="button" onClick={() => setMode("signup")} className="text-muted-foreground hover:text-foreground">
                  Create an account
                </button>
                <button type="button" onClick={() => setMode("forgot")} className="text-[var(--accent)] hover:underline">
                  Forgot password?
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setMode("signin")} className="text-muted-foreground hover:text-foreground">
                Back to sign in
              </button>
            )}
          </div>
        </div>
        <p className="mt-5 text-center text-[11.5px] leading-relaxed text-muted-foreground">
          Your resume stays private to your account. Scores are practice guidance, not hiring predictions.
        </p>
      </div>
    </div>
  );
}
