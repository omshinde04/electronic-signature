'use client';

import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Info, Receipt, CheckCircle2 } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default function BillingSettingsPage() {
  const { session } = useAuth();
  const [billing, setBilling] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkoutNotice, setCheckoutNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const isOwner = session?.role === 'OWNER';

  const loadBilling = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/billing');
      setBilling(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBilling();
  }, [loadBilling, session?.activeOrganization?.id]);

  async function handleCheckout() {
    setBusy(true);
    setCheckoutNotice('');
    setError('');
    try {
      const res = await apiFetch('/api/billing/checkout', { method: 'POST' });
      setCheckoutNotice(`Checkout initialized via ${res.data.provider}`);
    } catch (err) {
      setCheckoutNotice(err.message);
    } finally {
      setBusy(false);
    }
  }

  const sub = billing?.subscription;

  return (
    <DashboardShell>
      <div className="space-y-6">
        {error ? (
          <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
            {error}
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading billing details...</p>
        ) : billing ? (
          <>
            <div className="flex items-start gap-3 rounded-md border border-warning-border bg-warning-soft px-4 py-3 text-xs text-warning">
              <Info className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <strong>Adapter ({billing.provider.driver}):</strong> {billing.provider.note}
              </div>
            </div>

            {sub ? (
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="saas-icon-pill">
                      <CreditCard className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle>{sub.plan.name}</CardTitle>
                      <CardDescription>
                        {new Date(sub.currentPeriodStart).toLocaleDateString()} –{' '}
                        {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                      </CardDescription>
                    </div>
                  </div>
                  <Badge variant={sub.status === 'EXPIRED' ? 'destructive' : 'success'}>
                    {sub.status}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Documents sent</span>
                    <span className="font-semibold tabular-nums">
                      {sub.docsUsedInPeriod} / {sub.plan.monthlyDocLimit}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((sub.docsUsedInPeriod / sub.plan.monthlyDocLimit) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
              {billing.plans.map((plan) => {
                const isCurrent = sub?.plan?.code === plan.code;
                return (
                  <Card key={plan.id} interactive className={isCurrent ? 'border-primary/50' : ''}>
                    <CardHeader className="flex flex-row items-start justify-between space-y-0">
                      <div>
                        <CardTitle>{plan.name}</CardTitle>
                        <CardDescription className="mt-1 text-sm font-semibold text-foreground">
                          {plan.priceInrPaise === 0
                            ? `Free (${plan.trialDays || 14} days)`
                            : `₹${(plan.priceInrPaise / 100).toLocaleString('en-IN')} / month`}
                        </CardDescription>
                      </div>
                      {isCurrent ? <Badge variant="success">Active</Badge> : null}
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                        <span>Up to {plan.monthlyDocLimit} documents per period</span>
                      </div>
                      {plan.code === 'PRO' && !isCurrent ? (
                        isOwner ? (
                          <Button onClick={handleCheckout} disabled={busy} className="w-full" size="sm">
                            {busy ? 'Contacting Provider...' : 'Upgrade to Business Pro'}
                          </Button>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Only organization OWNER can upgrade plans.
                          </p>
                        )
                      ) : null}
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {checkoutNotice ? (
              <div className="rounded-md border border-border bg-card px-4 py-3 text-xs text-foreground">
                {checkoutNotice}
              </div>
            ) : null}

            <Card>
              <CardHeader className="flex flex-row items-center gap-2.5 space-y-0 pb-3">
                <div className="saas-icon-pill h-8 w-8">
                  <Receipt className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle>Billing History</CardTitle>
                  <CardDescription>Verified provider invoices</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {billing.invoices.length === 0 ? (
                  <p className="py-4 text-xs text-muted-foreground">No invoices recorded yet.</p>
                ) : (
                  <div className="divide-y divide-border">
                    {billing.invoices.map((inv) => (
                      <div key={inv.id} className="flex items-center justify-between py-3 text-xs">
                        <div>
                          <p className="font-semibold text-foreground tabular-nums">
                            {inv.currency} {(inv.amountPaise / 100).toFixed(2)}
                          </p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            {inv.providerInvoiceId || inv.id}
                          </p>
                        </div>
                        <Badge variant={inv.status === 'PAID' ? 'success' : 'destructive'}>
                          {inv.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
