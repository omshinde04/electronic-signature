'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Webhook,
} from 'lucide-react';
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
  const [guideTab, setGuideTab] = useState('prompt');
  const [copiedId, setCopiedId] = useState('');

  const [busy, setBusy] = useState(false);

  function copyWithFeedback(id, value) {
    navigator.clipboard?.writeText(value);
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId((curr) => (curr === id ? '' : curr));
    }, 2000);
  }

  const aiIntegrationPrompt = `Integrate the Arobix Sign REST API v1 and HMAC Webhook receiver into this application.

Environment Variables (never hardcode secrets in source files):
- AROBIX_API_BASE=${API_BASE}
- AROBIX_SIGN_API_KEY=<paste_esig_live_key_from_api_keys_dashboard>
- AROBIX_WEBHOOK_SECRET=<paste_whsec_secret_when_adding_webhook_endpoint>

1) Outbound API Client (Server-Side Only):
- Send Bearer auth header: "Authorization: Bearer " + process.env.AROBIX_SIGN_API_KEY
- Send "Idempotency-Key: <unique-uuid>" header on POST /api/v1/documents to prevent duplicate documents on retries.
- Supported REST API v1 endpoints:
  * GET  \${AROBIX_API_BASE}/api/v1/documents
  * POST \${AROBIX_API_BASE}/api/v1/documents
    Body: {
      "templateId": "<TEMPLATE_UUID_FROM_TEMPLATES_PAGE>",
      "title": "Agreement Title",
      "fieldValues": { "receiving_party": "Client Name" },
      "signingMode": "SEQUENTIAL", // or "PARALLEL"
      "sendImmediately": true,
      "recipients": [{ "name": "Signer Name", "email": "signer@example.com", "signingOrder": 1 }]
    }
  * GET  \${AROBIX_API_BASE}/api/v1/documents/:documentId
  * POST \${AROBIX_API_BASE}/api/v1/documents/:documentId/send
  * GET  \${AROBIX_API_BASE}/api/v1/documents/:documentId/files/:fileType   (ORIGINAL | PREPARED | COMPLETED | CERTIFICATE)
  * GET  \${AROBIX_API_BASE}/api/v1/documents/:documentId/audit

2) Inbound Webhook Route (POST /api/webhooks/arobix-sign):
- Read the UNPARSED raw request body BEFORE JSON parsing.
- Headers sent by Arobix Sign:
  * X-Webhook-Event: document.created | document.sent | document.viewed | recipient.signed | recipient.declined | document.completed | document.expired
  * X-Webhook-Delivery: <unique_event_uuid> (use for idempotent deduplication)
  * X-Webhook-Signature: t=<unix_seconds>,v1=<hmac_sha256_hex>
- Verify signature:
  * Parse timestamp t and v1 from X-Webhook-Signature; reject if |now - t| > 300s.
  * Compute expected = HMAC_SHA256(AROBIX_WEBHOOK_SECRET, \`\${t}.\${rawBody}\`) in hex.
  * Compare using crypto.timingSafeEqual; return HTTP 401 if invalid.
- Persist document status updates (e.g. on recipient.signed / document.completed) and return HTTP 200 quickly.`;

  const webhookVerifierSnippet = `import crypto from 'node:crypto';

// Mount with express.raw({ type: 'application/json' }) BEFORE express.json()
export function arobixWebhookHandler(req, res) {
  const signature = req.headers['x-webhook-signature'];
  const eventType = req.headers['x-webhook-event'];
  const deliveryId = req.headers['x-webhook-delivery'];
  const rawBody = req.body instanceof Buffer ? req.body.toString('utf8') : JSON.stringify(req.body);

  const parts = Object.fromEntries(
    String(signature || '').split(',').map((p) => p.split('='))
  );
  const timestamp = Number(parts.t);
  const v1 = parts.v1;

  if (!timestamp || !v1 || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) {
    return res.status(401).json({ error: 'Invalid or expired webhook timestamp' });
  }

  const expected = crypto
    .createHmac('sha256', process.env.AROBIX_WEBHOOK_SECRET)
    .update(\`\${timestamp}.\${rawBody}\`)
    .digest('hex');

  const valid =
    Buffer.byteLength(expected) === Buffer.byteLength(v1) &&
    crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(v1, 'utf8'));

  if (!valid) {
    return res.status(401).json({ error: 'Invalid webhook HMAC signature' });
  }

  const payload = JSON.parse(rawBody);
  // Deduplicate by deliveryId, then handle eventType (e.g., 'document.completed')
  console.log('Verified Arobix webhook:', { deliveryId, eventType, documentId: payload.documentId });
  return res.status(200).json({ received: true });
}`;

  const curlReferenceSnippet = `# 1. List organization documents
curl -s -H "Authorization: Bearer esig_live_YOUR_API_KEY" \\
  "${API_BASE}/api/v1/documents"

# 2. Create & send a document from a template (idempotent)
curl -s -X POST "${API_BASE}/api/v1/documents" \\
  -H "Authorization: Bearer esig_live_YOUR_API_KEY" \\
  -H "Idempotency-Key: req-12345" \\
  -H "Content-Type: application/json" \\
  -d '{"templateId":"<TEMPLATE_UUID>","title":"API NDA","signingMode":"SEQUENTIAL","sendImmediately":true,"recipients":[{"name":"Signer","email":"signer@example.com","signingOrder":1}]}'

# 3. Verify hash-chained audit trail & completion certificate
curl -s -H "Authorization: Bearer esig_live_YOUR_API_KEY" \\
  "${API_BASE}/api/v1/documents/<DOCUMENT_UUID>/audit"`;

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
          <div className="rounded-md border border-success-border bg-success-soft p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-success">
                API Key Created — Copy now (shown once):
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => copyWithFeedback('prompt-banner', aiIntegrationPrompt)}
              >
                {copiedId === 'prompt-banner' ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                )}
                {copiedId === 'prompt-banner' ? 'Prompt Copied!' : 'Copy AI Integration Prompt'}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded border border-success-border bg-card px-3 py-2 font-mono text-xs">
                {createdRawKey}
              </code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => copyWithFeedback('rawKey', createdRawKey)}
              >
                {copiedId === 'rawKey' ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === 'rawKey' ? 'Copied' : 'Copy Key'}
              </Button>
            </div>
          </div>
        ) : null}

        {createdSecret ? (
          <div className="rounded-md border border-success-border bg-success-soft p-4 space-y-2">
            <p className="text-xs font-semibold text-success">
              Webhook Signing Secret — Save now (shown once):
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded border border-success-border bg-card px-3 py-2 font-mono text-xs">
                {createdSecret}
              </code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => copyWithFeedback('secret', createdSecret)}
              >
                {copiedId === 'secret' ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === 'secret' ? 'Copied' : 'Copy'}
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
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between space-y-0 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="saas-icon-pill h-8 w-8">
                <Code2 className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>Developer Integration Kit &amp; AI Agent Prompt</CardTitle>
                <CardDescription>
                  Copy the AI setup prompt into Antigravity, Cursor, or Claude Code to wire APIs &amp; webhooks into any external app
                </CardDescription>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-muted/50 p-1">
              <Button
                type="button"
                size="sm"
                variant={guideTab === 'prompt' ? 'default' : 'ghost'}
                onClick={() => setGuideTab('prompt')}
              >
                <Sparkles className="h-3.5 w-3.5" />
                AI Agent Prompt
              </Button>
              <Button
                type="button"
                size="sm"
                variant={guideTab === 'webhook' ? 'default' : 'ghost'}
                onClick={() => setGuideTab('webhook')}
              >
                <Webhook className="h-3.5 w-3.5" />
                Webhook HMAC Code
              </Button>
              <Button
                type="button"
                size="sm"
                variant={guideTab === 'curl' ? 'default' : 'ghost'}
                onClick={() => setGuideTab('curl')}
              >
                <Code2 className="h-3.5 w-3.5" />
                cURL Quickstart
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {guideTab === 'prompt'
                  ? 'Paste this full specification into your AI coding agent inside your target app repository (e.g. CRM, HR portal, or admin panel).'
                  : guideTab === 'webhook'
                    ? 'Express middleware verifying X-Webhook-Signature (t=<unix>,v1=<hmac_sha256>) over the unparsed raw request body.'
                    : 'Quick Terminal commands targeting your live REST API v1 endpoints.'}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  copyWithFeedback(
                    `guide-${guideTab}`,
                    guideTab === 'prompt'
                      ? aiIntegrationPrompt
                      : guideTab === 'webhook'
                        ? webhookVerifierSnippet
                        : curlReferenceSnippet
                  )
                }
              >
                {copiedId === `guide-${guideTab}` ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === `guide-${guideTab}` ? 'Copied!' : 'Copy Snippet'}
              </Button>
            </div>
            <pre className="max-h-96 overflow-auto rounded-md bg-sidebar p-4 text-xs leading-relaxed text-sidebar-foreground">
              {guideTab === 'prompt'
                ? aiIntegrationPrompt
                : guideTab === 'webhook'
                  ? webhookVerifierSnippet
                  : curlReferenceSnippet}
            </pre>
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}
