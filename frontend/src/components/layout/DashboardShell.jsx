'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  FileText,
  Files,
  Users,
  Code2,
  CreditCard,
  LogOut,
  Building2,
  FileSignature,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { cn } from '@/lib/utils';

const WORKSPACE_NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['OWNER', 'ADMIN', 'VIEWER', 'RECIPIENT'] },
  { href: '/documents', label: 'Documents', icon: FileText, roles: ['OWNER', 'ADMIN', 'VIEWER'] },
  { href: '/templates', label: 'Templates', icon: Files, roles: ['OWNER', 'ADMIN', 'VIEWER'] },
];

const ADMIN_NAV = [
  { href: '/settings/team', label: 'Team & Roles', icon: Users, roles: ['OWNER', 'ADMIN', 'VIEWER'] },
  { href: '/settings/developers', label: 'API & Webhooks', icon: Code2, roles: ['OWNER', 'ADMIN'] },
  { href: '/settings/billing', label: 'Billing & Usage', icon: CreditCard, roles: ['OWNER', 'ADMIN'] },
];

function getPageHeaderTitle(pathname) {
  if (pathname === '/dashboard') return 'Dashboard';
  if (pathname === '/documents') return 'Documents';
  if (pathname.startsWith('/documents/')) return 'Document Workspace';
  if (pathname === '/templates') return 'Templates';
  if (pathname === '/settings/team') return 'Team & Roles';
  if (pathname === '/settings/developers') return 'API & Webhooks';
  if (pathname === '/settings/billing') return 'Billing & Usage';
  return 'Workspace';
}

function getInitials(name) {
  return String(name || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function DashboardShell({ children }) {
  const { session, loading, logout, switchOrg } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!loading && !session) {
      router.replace('/login');
    }
  }, [loading, session, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-3 text-sm font-medium text-muted-foreground">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          Loading workspace...
        </div>
      </div>
    );
  }

  const visibleWorkspace = WORKSPACE_NAV.filter((item) => item.roles.includes(session.role));
  const visibleAdmin = ADMIN_NAV.filter((item) => item.roles.includes(session.role));

  const renderNavLink = (item) => {
    const Icon = item.icon;
    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
    return (
      <Link
        key={item.href}
        href={item.href}
        className={cn(
          'group flex items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium transition-all duration-150',
          active
            ? 'bg-sidebar-active text-sidebar-active-foreground shadow-sm'
            : 'text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground'
        )}
      >
        <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-white' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} />
        <span>{item.label}</span>
      </Link>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-5">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-sidebar-active text-white shadow-sm">
            <FileSignature className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-sidebar-foreground">
            Arobix Sign
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded p-1 text-sidebar-muted hover:text-sidebar-foreground md:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-sidebar-border px-4 py-3.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-sidebar-muted">
            <Building2 className="h-3.5 w-3.5" />
            Organization
          </span>
          <span className="rounded bg-sidebar-hover px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-sidebar-foreground">
            {session.role}
          </span>
        </div>
        {session.memberships.length > 1 ? (
          <select
            className="mt-2 w-full rounded-md border border-sidebar-border bg-sidebar-hover px-2.5 py-1.5 text-xs font-medium text-sidebar-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-active"
            value={session.activeOrganization.id}
            onChange={(e) => switchOrg(e.target.value)}
          >
            {session.memberships.map((m) => (
              <option key={m.organization.id} value={m.organization.id}>
                {m.organization.name} ({m.role})
              </option>
            ))}
          </select>
        ) : (
          <p className="mt-1.5 truncate text-sm font-semibold text-sidebar-foreground">
            {session.activeOrganization.name}
          </p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        <div className="space-y-1">
          <p className="saas-section-label px-3 pb-1">Workspace</p>
          {visibleWorkspace.map(renderNavLink)}
        </div>

        {visibleAdmin.length > 0 ? (
          <div className="space-y-1">
            <p className="saas-section-label px-3 pb-1">Administration</p>
            {visibleAdmin.map(renderNavLink)}
          </div>
        ) : null}
      </div>

      <div className="border-t border-sidebar-border p-3.5">
        <div className="flex items-center gap-3 rounded-md bg-sidebar-hover/60 px-3 py-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sidebar-active/20 text-xs font-bold text-sidebar-foreground">
            {getInitials(session.user.fullName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-sidebar-foreground">
              {session.user.fullName}
            </p>
            <p className="truncate text-[11px] text-sidebar-muted">{session.user.email}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
            className="rounded-md p-1.5 text-sidebar-muted transition-colors hover:bg-sidebar-border hover:text-sidebar-foreground"
            title="Sign Out"
            aria-label="Sign Out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Desktop Sidebar */}
      <aside className="saas-sidebar hidden h-full w-[var(--sidebar-width)] shrink-0 md:flex md:flex-col">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="saas-sidebar relative z-10 h-full w-72 max-w-[85vw]">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        {/* Pinned Executive Top Header */}
        <header className="saas-header z-30 flex shrink-0 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md border border-border bg-card p-1.5 text-foreground md:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate text-base font-semibold tracking-tight text-foreground">
              {getPageHeaderTitle(pathname)}
            </h1>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
