"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard, Users, Banknote, HeartHandshake, Leaf, Landmark, Sparkles, TrendingUp,
  FileBarChart, Database, Inbox, ShieldCheck, ScrollText, Settings, LogOut, Menu, X,
  PanelLeftClose, PanelLeftOpen, MapPin, BookOpen, FileUp,
} from "lucide-react";
import { logoutAction } from "@/app/login/actions";
import type { RoleCode } from "@/lib/roles";

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard; roles?: RoleCode[] };

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/data/arrivals", label: "Tourist Arrivals", icon: Users },
  { href: "/data/economic", label: "Economic Impact", icon: Banknote },
  { href: "/data/social", label: "Social Impact", icon: HeartHandshake },
  { href: "/data/environmental", label: "Environmental Impact", icon: Leaf },
  { href: "/destinations", label: "Destinations", icon: MapPin },
  { href: "/governance", label: "Governance", icon: Landmark },
  { href: "/ai-analytics", label: "AI Analytics", icon: Sparkles },
  { href: "/forecasting", label: "Forecasting", icon: TrendingUp },
  { href: "/reports", label: "Reports", icon: FileBarChart },
  { href: "/data-sources", label: "Data Sources", icon: Database },
  { href: "/import-csv", label: "Import CSV", icon: FileUp, roles: ["encoder", "admin"] },
  { href: "/import-logs", label: "Import Logs", icon: Inbox },
  { href: "/admins", label: "Administrator Management", icon: ShieldCheck, roles: ["admin"] },
  { href: "/audit-logs", label: "Audit Logs", icon: ScrollText, roles: ["admin"] },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/guide", label: "User Guide", icon: BookOpen },
];

export function Shell({
  children,
  user,
  badges = {},
}: {
  children: ReactNode;
  /** Pending-review counts keyed by nav href */
  badges?: Record<string, number>;
  user: { name: string; email: string; roleLabel: string; role: RoleCode };
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setCollapsed(localStorage.getItem("tiadas.sidebar") === "collapsed");
  }, []);
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("tiadas.sidebar", next ? "collapsed" : "open");
  };

  const items = NAV.filter((n) => !n.roles || n.roles.includes(user.role));
  // The item just clicked is highlighted at once, before the new page arrives.
  const [clicked, setClicked] = useState<{ href: string; from: string } | null>(null);
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setClicked(null);
  }
  const pendingHref = clicked && clicked.from === pathname ? clicked.href : null;
  const onPath = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const isActive = (href: string) => (pendingHref ? pendingHref === href : onPath(href));

  const nav = (compact: boolean) => (
    <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
      {items.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          title={compact ? label : undefined}
          aria-current={isActive(href) ? "page" : undefined}
          onClick={() => setClicked({ href, from: pathname })}
          className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
            isActive(href) ? "bg-white/12 text-white" : "text-slate-300 hover:bg-white/8 hover:text-white"
          } ${compact ? "justify-center px-2" : ""}`}
        >
          <Icon className={`h-4.5 w-4.5 shrink-0 ${isActive(href) ? "text-sky-brand" : ""}`} aria-hidden />
          {!compact && <span className="truncate">{label}</span>}
          {(badges[href] ?? 0) > 0 && (
            compact ? (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-400" aria-label={`${badges[href]} pending review`} />
            ) : (
              <span className="ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-navy-900" title={`${badges[href]} pending review`}>
                {badges[href] > 99 ? "99+" : badges[href]}
              </span>
            )
          )}
          {!compact && <PendingDot />}
        </Link>
      ))}
      <form action={logoutAction}>
        <button
          type="submit"
          title={compact ? "Logout" : undefined}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/8 hover:text-white ${
            compact ? "justify-center px-2" : ""
          }`}
        >
          <LogOut className="h-4.5 w-4.5 shrink-0" aria-hidden />
          {!compact && <span>Logout</span>}
        </button>
      </form>
    </nav>
  );

  const brand = (compact: boolean) => (
    <div className={`flex items-center gap-3 border-b border-white/10 px-4 py-4 ${compact ? "justify-center px-2" : ""}`}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-brand to-teal-brand text-sm font-bold text-navy-950">
        10
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          <p className="text-sm font-semibold text-white">TIA-DAS</p>
          <p className="truncate text-[11px] text-slate-400">CONNECT-DAET.ph · Daet MTCAO</p>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside
        className={`no-print sticky top-0 hidden h-screen shrink-0 flex-col bg-navy-900 transition-[width] duration-200 lg:flex ${
          collapsed ? "w-[68px]" : "w-64"
        }`}
      >
        {brand(collapsed)}
        {nav(collapsed)}
        <button
          onClick={toggle}
          className="m-2 flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-400 hover:bg-white/8 hover:text-white"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          {!collapsed && "Collapse"}
        </button>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/60" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="relative flex h-full w-72 flex-col bg-navy-900">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded p-1 text-slate-300 hover:text-white"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            {brand(false)}
            {nav(false)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <p className="hidden truncate text-sm text-slate-500 sm:block">
            Daet Tourism Impact Assessment and Data Analytics System
          </p>
          <div className="ml-auto flex items-center gap-3">
            <div className="text-right leading-tight">
              <p className="max-w-[180px] truncate text-sm font-medium text-slate-800">{user.name}</p>
              <p className="text-[11px] text-slate-500">{user.roleLabel}</p>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-800 text-xs font-semibold text-white" aria-hidden>
              {user.name
                .split(/\s+/)
                .map((s) => s[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </div>
          </div>
        </header>
        <main className="print-full mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
        <footer className="no-print border-t border-slate-200 px-6 py-3 text-center text-[11px] text-slate-500">
          TIA-DAS · Subsystem 10 of CONNECT-DAET.ph · Municipal Tourism, Culture and Arts Office, Daet, Camarines Norte
        </footer>
      </div>
    </div>
  );
}

/** Small spinner on a sidebar link while its page is loading. */
function PendingDot() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span aria-hidden className="ml-1.5 h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-white/30 border-t-white" />
  ) : null;
}
