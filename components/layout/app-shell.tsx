"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Briefcase,
  BookOpen,
  FileText,
  LayoutDashboard,
  Map,
  Mic,
  MoreHorizontal,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { api, ApiFailure } from "@/lib/api";
import { cn } from "@/lib/utils";

type User = { id: string; email: string; name?: string | null; role: string; target_role?: string | null; grad_year?: number | null };
type Dash = {
  readiness: number;
  resume: { score: number | null; claims_count: number } | null;
  interview: { id: string; score: number | null; status: string } | null;
  counts: { claims: number };
};

export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="font-editorial text-[22px] leading-none tracking-tight text-foreground">
      PrepPath
    </Link>
  );
}

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, badge: "" },
  { href: "/resume", label: "Resume", icon: FileText, badge: "resume" },
  { href: "/interview", label: "Interview", icon: Mic, badge: "interview" },
  { href: "/practice", label: "Practice", icon: BookOpen, badge: "" },
  { href: "/roadmap", label: "Roadmap", icon: Map, badge: "" },
  { href: "/jobs", label: "Jobs", icon: Briefcase, badge: "" },
  { href: "/tracker", label: "Tracker", icon: ShieldCheck, badge: "" },
  { href: "/settings", label: "Settings", icon: Settings, badge: "" },
] as const;

function badgeValue(key: string, dash: Dash | null) {
  if (!dash || !key) return null;
  if (key === "resume") return dash.resume?.score != null ? String(Math.round(dash.resume.score)) : null;
  if (key === "interview") return dash.interview ? String(dash.interview.score != null ? Math.round(dash.interview.score) : 1) : null;
  return null;
}

export function useSession() {
  const [user, setUser] = useState<User | null>(null);
  const [dash, setDash] = useState<Dash | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    Promise.all([api.get("/me"), api.get("/dashboard")])
      .then(([me, dashboard]) => {
        if (!alive) return;
        setUser(me.user);
        setDash(dashboard);
      })
      .catch((err) => {
        if (err instanceof ApiFailure && err.status === 401) router.replace("/login");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [router]);

  return { user, dash, loading };
}

export function AppShell({
  children,
  title,
  subtitle,
  actions,
}: {
  children: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const { user, dash, loading } = useSession();
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-[232px] shrink-0 border-r border-border bg-background md:flex md:flex-col">
        <div className="px-6 pb-6 pt-6">
          <Wordmark href="/dashboard" />
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            const Icon = item.icon;
            const badge = badgeValue(item.badge, dash);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13.5px] transition-colors duration-150",
                  active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <Icon size={16} strokeWidth={1.5} />
                <span className="flex-1">{item.label}</span>
                {badge && <span className="metric-value text-[11px] text-muted-foreground">{badge}</span>}
              </Link>
            );
          })}
          {user?.role === "admin" && (
            <Link
              href="/admin"
              className={cn(
                "flex items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13.5px]",
                pathname.startsWith("/admin") ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60",
              )}
            >
              <ShieldCheck size={16} strokeWidth={1.5} />
              Admin &amp; model ops
            </Link>
          )}
        </nav>
        <div className="border-t border-border px-6 py-4">
          <p className="truncate text-[13px] font-medium">{user?.name || "Signed in"}</p>
          <p className="truncate text-[11.5px] text-muted-foreground">{user?.email || (loading ? "Loading..." : "")}</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <header className="border-b border-border px-5 py-5 md:px-8 md:py-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="mb-2 md:hidden">
                <Wordmark href="/dashboard" />
              </div>
              <h1 className="font-[family-name:var(--font-heading)] text-[22px] font-semibold tracking-[-0.01em]">{title}</h1>
              {subtitle && <div className="mt-1 text-[13px] text-muted-foreground">{subtitle}</div>}
            </div>
            <div className="flex items-center gap-3">{actions}</div>
          </div>
        </header>
        <main className="flex-1 px-5 py-6 md:px-8 md:py-8">
          <div className="mx-auto w-full max-w-[1080px]">{children}</div>
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-20 flex items-stretch justify-around border-t border-border bg-background md:hidden">
        {NAV.slice(0, 4).map((item) => {
          const active = pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn("flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px]", active ? "text-foreground" : "text-muted-foreground")}
            >
              <Icon size={18} strokeWidth={1.5} />
              {item.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className="flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] text-muted-foreground"
          aria-expanded={moreOpen}
        >
          <MoreHorizontal size={18} strokeWidth={1.5} />
          More
        </button>
        {moreOpen && (
          <div className="surface-card absolute bottom-[58px] left-3 right-3 p-2">
            {NAV.slice(4).map((item) => (
              <Link key={item.href} href={item.href} className="block rounded-[8px] px-3 py-2 text-[13px] hover:bg-muted" onClick={() => setMoreOpen(false)}>
                {item.label}
              </Link>
            ))}
          </div>
        )}
      </nav>
    </div>
  );
}
