'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  FileText,
  Clock,
  CheckCircle2,
  Users,
  Upload,
  Files,
  ArrowRight,
  History,
  Gauge,
} from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const DOC_STATUS_BADGE = {
  DRAFT: 'secondary',
  SENT: 'default',
  IN_PROGRESS: 'warning',
  PENDING_PROVIDER: 'warning',
  COMPLETED: 'success',
  DECLINED: 'destructive',
  EXPIRED: 'destructive',
};

export default function DashboardPage() {
  const { session } = useAuth();
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!session) return;
    if (session.role === 'RECIPIENT') {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    apiFetch('/api/dashboard')
      .then((res) => {
        if (!cancelled) setDashboard(res.data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session]);

  if (session?.role === 'RECIPIENT') {
    return (
      <DashboardShell>
        <Card>
          <CardHeader>
            <CardTitle>{session.activeOrganization?.name}</CardTitle>
            <CardDescription>
              Signed in as RECIPIENT. Open your email signing link to review and sign documents.
            </CardDescription>
          </CardHeader>
        </Card>
      </DashboardShell>
    );
  }

  const sub = dashboard?.subscription;
  const metrics = dashboard?.metrics;
  const usagePct =
    sub && sub.monthlyDocLimit > 0
      ? Math.min(100, Math.round((sub.docsUsedInPeriod / sub.monthlyDocLimit) * 100))
      : 0;

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs font-medium text-muted-foreground">
            Real-time metrics for <span className="font-semibold text-foreground">{session?.activeOrganization?.name}</span>
          </p>
          {['OWNER', 'ADMIN'].includes(session?.role) ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/documents">
                <Button variant="outline" size="sm">
                  <Upload className="h-3.5 w-3.5" />
                  Upload PDF
                </Button>
              </Link>
              <Link href="/templates">
                <Button size="sm">
                  <Files className="h-3.5 w-3.5" />
                  Use Template
                </Button>
              </Link>
            </div>
          ) : null}
        </div>

        {error ? (
          <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <Card key={i} className="h-28 animate-pulse bg-card/70" />
            ))}
          </div>
        ) : dashboard ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card interactive>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Total Documents</p>
                      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
                        {metrics.totalDocuments}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {metrics.draftDocuments} drafts • {metrics.declinedDocuments + metrics.expiredDocuments} closed
                      </p>
                    </div>
                    <div className="saas-icon-pill">
                      <FileText className="h-4 w-4" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card interactive>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Pending / In Progress</p>
                      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
                        {metrics.pendingDocuments}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {metrics.statusCounts.SENT} sent • {metrics.inProgressDocuments} active
                      </p>
                    </div>
                    <div className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-warning-soft text-warning">
                      <Clock className="h-4 w-4" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card interactive>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Completed</p>
                      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
                        {metrics.completedDocuments}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Flattened & certified
                      </p>
                    </div>
                    <div className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-success-soft text-success">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card interactive>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Recipients</p>
                      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
                        {metrics.totalRecipients}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {metrics.signedRecipients} signatures collected
                      </p>
                    </div>
                    <div className="saas-icon-pill">
                      <Users className="h-4 w-4" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {sub ? (
              <Card>
                <CardContent className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="saas-icon-pill">
                        <Gauge className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">{sub.planName}</span>
                          <Badge variant={sub.status === 'EXPIRED' ? 'destructive' : 'success'}>
                            {sub.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground tabular-nums">
                            {sub.docsUsedInPeriod} / {sub.monthlyDocLimit}
                          </span>{' '}
                          documents sent
                          {sub.trialEndsAt
                            ? ` • Ends ${new Date(sub.trialEndsAt).toLocaleDateString()}`
                            : ''}
                        </p>
                      </div>
                    </div>
                    {['OWNER', 'ADMIN'].includes(session?.role) ? (
                      <Link href="/settings/billing">
                        <Button variant="outline" size="sm">Manage Quota</Button>
                      </Link>
                    ) : null}
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        usagePct >= 90 ? 'bg-destructive' : 'bg-primary'
                      }`}
                      style={{ width: `${usagePct}%` }}
                    />
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="saas-icon-pill h-8 w-8">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle>Recent Documents</CardTitle>
                      <CardDescription>Latest organization agreements</CardDescription>
                    </div>
                  </div>
                  <Link href="/documents">
                    <Button variant="ghost" size="sm">View All</Button>
                  </Link>
                </CardHeader>
                <CardContent>
                  {dashboard.recentDocuments.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No documents yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-border">
                      {dashboard.recentDocuments.map((doc) => (
                        <Link
                          key={doc.id}
                          href={`/documents/${doc.id}`}
                          className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-muted/40 -mx-2 px-2 rounded-md"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {doc.title}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {doc.signingMode} • {doc._count.recipients} recipient(s)
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Badge variant={DOC_STATUS_BADGE[doc.status] || 'outline'}>
                              {doc.status}
                            </Badge>
                            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="saas-icon-pill h-8 w-8">
                      <History className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle>Recent Audit Activity</CardTitle>
                      <CardDescription>Hash-chained lifecycle events</CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {dashboard.recentActivity.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No audit events recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-border">
                      {dashboard.recentActivity.slice(0, 6).map((ev) => (
                        <div key={ev.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Badge variant="outline">{ev.eventType}</Badge>
                              <span className="truncate font-medium text-foreground">
                                {ev.document?.title || ev.actorLabel || ev.actorType}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                              {ev.actorLabel || ev.actorType}
                            </p>
                          </div>
                          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                            {new Date(ev.createdAt).toLocaleTimeString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
