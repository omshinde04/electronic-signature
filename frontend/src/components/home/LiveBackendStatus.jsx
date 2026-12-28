'use client';

import { useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { API_BASE } from '@/lib/apiClient';
import { Badge } from '@/components/ui/badge';

export function LiveBackendStatus() {
  const [state, setState] = useState({ status: 'checking', data: null, error: '' });

  async function checkHealth() {
    setState((prev) => ({ ...prev, status: 'checking', error: '' }));
    try {
      const res = await fetch(`${API_BASE}/health`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setState({ status: 'degraded', data: json, error: 'Backend responded with degraded check' });
        return;
      }
      setState({ status: 'online', data: json, error: '' });
    } catch {
      setState({
        status: 'waking',
        data: null,
        error: 'Free-tier API instance may be waking up (~30–50s on first visit).',
      });
    }
  }

  useEffect(() => {
    checkHealth();
  }, []);

  const adapters = state.data?.adapters;
  const checks = state.data?.checks;

  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="saas-icon-pill h-8 w-8">
            <Activity className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-foreground">Live Environment Telemetry</p>
            <p className="text-[11px] text-muted-foreground">
              {state.status === 'online'
                ? `Connected to ${state.data.environment} API (${API_BASE})`
                : state.status === 'checking'
                  ? 'Pinging API /health endpoint (auto-wakes Render free tier)...'
                  : state.error}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {state.status === 'online' ? (
            <>
              <Badge variant="success">API Online</Badge>
              <Badge variant="outline">DB: {checks?.database || 'ok'}</Badge>
              <Badge variant="outline">Redis: {checks?.redis || 'ok'}</Badge>
              <Badge variant="outline">Storage: {adapters?.storage}</Badge>
              <Badge variant="outline">Email: {adapters?.email}</Badge>
              <Badge variant="warning">SMS: {adapters?.sms}</Badge>
              <Badge variant="warning">eSign: {adapters?.esign}</Badge>
            </>
          ) : state.status === 'checking' ? (
            <Badge variant="secondary">Checking /health...</Badge>
          ) : (
            <button
              type="button"
              onClick={checkHealth}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
            >
              <RefreshCw className="h-3 w-3" />
              Retry /health
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
