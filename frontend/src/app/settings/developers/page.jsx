'use client';

import { useCallback, useEffect, useState } from 'react';
import { Code2, Copy, KeyRound, RefreshCw, ShieldCheck, Trash2, Webhook } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch, API_BASE } from '@/lib/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const ALL_SCOPES = ['documents:read', 'documents:write', 'webhooks:manage'];
const ALL_EVENTS = [
  'document.created',
  'document.sent',
  'document.viewed',
  'recipient.signed',
  'recipient.declined',
  'document.completed',
  'document.expired',
];

const DELIVERY_BADGE = {
  PENDING: 'secondary',
  DELIVERED: 'success',
  RETRYING: 'warning',
  FAILED: 'destructive',
};

export default function DevelopersSettingsPage() {
  const { session } = useAuth();
  const [keys, setKeys] = useState([]);
  const [webhooks, setWebhooks] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [esignStatus, setEsignStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [keyName, setKeyName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState(['documents:read', 'documents:write']);
  const [createdRawKey, setCreatedRawKey] = useState('');

  const [hookUrl, setHookUrl] = useState('');
  const [hookDesc, setHookDesc] = useState('');
  const [selectedEvents, setSelectedEvents] = useState(['document.sent', 'document.completed']);
  const [createdSecret, setCreatedSecret] = useState('');

  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [keysRes, hooksRes, delivRes, esignRes] = await Promise.all([
        apiFetch('/api/developers/keys'),
        apiFetch('/api/developers/webhooks'),
        apiFetch('/api/developers/webhooks/deliveries'),
        apiFetch('/api/esign/status'),
      ]);
      setKeys(keysRes.data);
      setWebhooks(hooksRes.data);
      setDeliveries(delivRes.data);
      setEsignStatus(esignRes.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll, session?.activeOrganization?.id]);

  function toggleItem(list, setList, value) {
    setList((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]));
  }

  async function handleCreateKey(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setCreatedRawKey('');
    try {
      const res = await apiFetch('/api/developers/keys', {
        method: 'POST',
        body: { name: keyName.trim(), scopes: selectedScopes },
      });
      setCreatedRawKey(res.data.rawKey);
      setKeyName('');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeKey(keyId) {
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/developers/keys/${keyId}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateWebhook(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setCreatedSecret('');
    try {
      const res = await apiFetch('/api/developers/webhooks', {
        method: 'POST',
        body: {
          url: hookUrl.trim(),
          description: hookDesc.trim() || undefined,
          events: selectedEvents,
        },
      });
      setCreatedSecret(res.data.signingSecret);
      setHookUrl('');
      setHookDesc('');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleWebhook(endpoint) {
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/developers/webhooks/${endpoint.id}`, {
        method: 'PATCH',
        body: { isActive: !endpoint.isActive },
      });
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteWebhook(endpointId) {
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/developers/webhooks/${endpointId}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryDelivery(deliveryId) {
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/developers/webhooks/deliveries/${deliveryId}/retry`, {
        method: 'POST',
      });
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-end">
          <Button variant="outline" size="sm" onClick={loadAll} disabled={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        {error ? (
          <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
            {error}
          </div>
        ) : null}

        {createdRawKey ? (
          <div className="rounded-md border border-success-border bg-success-soft p-4 space-y-2">
            <p className="text-xs font-semibold text-success">
              API Key Created — Copy now (shown once):
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded border border-success-border bg-card px-3 py-2 font-mono text-xs">
                {createdRawKey}
              </code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigator.clipboard?.writeText(createdRawKey)}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </Button>
            </div>
          </div>
        ) : null}

        {createdSecret ? (
          <div className="rounded-md border border-success-border bg-success-soft p-4 space-y-2">
            <p className="text-xs font-semibold text-success">
              Webhook Signing Secret — Save now (shown once):
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded border border-success-border bg-card px-3 py-2 font-mono text-xs">
                {createdSecret}
              </code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigator.clipboard?.writeText(createdSecret)}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </Button>
            </div>
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-4">
              <div className="saas-icon-pill">
                <KeyRound className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>API Keys</CardTitle>
                <CardDescription>SHA-256 hashed • Bearer authentication</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleCreateKey} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="keyName">Key Name</Label>
                  <Input
                    id="keyName"
                    required
                    placeholder="ERP Integration Key"
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Scopes</Label>
                  <div className="flex flex-wrap gap-2">
                    {ALL_SCOPES.map((scope) => (
                      <label
                        key={scope}
                        className="flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedScopes.includes(scope)}
                          onChange={() => toggleItem(selectedScopes, setSelectedScopes, scope)}
                        />
                        {scope}
                      </label>
                    ))}
                  </div>
                </div>
                <Button type="submit" size="sm" disabled={busy || selectedScopes.length === 0}>
                  Generate API Key
                </Button>
              </form>

              <div className="divide-y divide-border pt-2">
                {keys.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No API keys created.</p>
                ) : (
                  keys.map((k) => (
                    <div key={k.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <div>
                        <p className="font-semibold text-foreground">{k.name}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {k.keyPrefix}... • {k.scopes.join(', ')}
                        </p>
                      </div>
                      {k.revokedAt ? (
                        <Badge variant="destructive">Revoked</Badge>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => handleRevokeKey(k.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-4">
              <div className="saas-icon-pill">
                <Webhook className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>Webhook Endpoints</CardTitle>
                <CardDescription>HMAC-SHA256 signed • SSRF-guarded</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleCreateWebhook} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="hookUrl">Callback URL</Label>
                  <Input
                    id="hookUrl"
                    type="url"
                    required
                    placeholder="https://api.yourapp.com/webhooks/arobix"
                    value={hookUrl}
                    onChange={(e) => setHookUrl(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hookDesc">Description (optional)</Label>
                  <Input
                    id="hookDesc"
                    placeholder="CRM status sync"
                    value={hookDesc}
                    onChange={(e) => setHookDesc(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Events</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_EVENTS.map((ev) => (
                      <label
                        key={ev}
                        className="flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-[11px] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedEvents.includes(ev)}
                          onChange={() => toggleItem(selectedEvents, setSelectedEvents, ev)}
                        />
                        {ev}
                      </label>
                    ))}
                  </div>
                </div>
                <Button type="submit" size="sm" disabled={busy || selectedEvents.length === 0}>
                  Add Webhook Endpoint
                </Button>
              </form>

              <div className="divide-y divide-border pt-2">
                {webhooks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No webhook endpoints configured.</p>
                ) : (
                  webhooks.map((ep) => (
                    <div key={ep.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">{ep.url}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{ep.events.join(', ')}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleToggleWebhook(ep)}
                        >
                          {ep.isActive ? 'Active' : 'Paused'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => handleDeleteWebhook(ep.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center gap-2.5 space-y-0 pb-3">
            <div className="saas-icon-pill h-8 w-8">
              <Webhook className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Webhook Delivery History</CardTitle>
              <CardDescription>BullMQ outbound attempts and retries</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {deliveries.length === 0 ? (
              <p className="py-4 text-xs text-muted-foreground">No webhook deliveries yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {deliveries.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Badge variant={DELIVERY_BADGE[d.status] || 'outline'}>{d.status}</Badge>
                        <span className="font-semibold text-foreground">{d.eventType}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">{d.eventId}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {d.webhookEndpoint?.url} • Attempts: {d.attemptCount}/{d.maxAttempts}
                        {d.httpStatus ? ` • HTTP ${d.httpStatus}` : ''}
                        {d.lastError ? ` • ${d.lastError}` : ''}
                      </p>
                    </div>
                    {d.status !== 'DELIVERED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => handleRetryDelivery(d.id)}
                      >
                        Retry
                      </Button>
                    ) : (
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {new Date(d.deliveredAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {esignStatus ? (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="saas-icon-pill h-8 w-8">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle>Aadhaar eSign Provider Status (CCA Model)</CardTitle>
                  <CardDescription>{esignStatus.model}</CardDescription>
                </div>
              </div>
              <Badge variant={esignStatus.liveReady ? 'success' : 'warning'}>
                Driver: {esignStatus.driver}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(esignStatus.credentialsPresent || {}).map(([key, present]) => (
                  <Badge key={key} variant={present ? 'success' : 'outline'}>
                    {key}: {present ? 'Configured' : 'Missing'}
                  </Badge>
                ))}
              </div>
              <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                {(esignStatus.onboardingRequirements || []).map((reqItem) => (
                  <li key={reqItem}>{reqItem}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader className="flex flex-row items-center gap-2.5 space-y-0 pb-3">
            <div className="saas-icon-pill h-8 w-8">
              <Code2 className="h-4 w-4" />
            </div>
            <CardTitle>Quick REST API v1 Reference</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-md bg-sidebar p-4 text-xs text-sidebar-foreground">
{`curl -X GET "${API_BASE}/api/v1/documents" \\
  -H "Authorization: Bearer esig_live_YOUR_API_KEY"

curl -X POST "${API_BASE}/api/v1/documents" \\
  -H "Authorization: Bearer esig_live_YOUR_API_KEY" \\
  -H "Idempotency-Key: req-12345" \\
  -H "Content-Type: application/json" \\
  -d '{"templateId":"<UUID>","title":"API NDA","sendImmediately":true,"recipients":[{"name":"Signer","email":"signer@example.com"}]}'`}
            </pre>
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}
