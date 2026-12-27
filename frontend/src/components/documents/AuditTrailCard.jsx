'use client';

import { Award, CheckCircle2, ShieldAlert, History } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

/**
 * Displays the hash-chained audit history, tamper-verification badge, and Completion Certificate summary.
 */
export function AuditTrailCard({ audit, onDownloadCertificate }) {
  if (!audit) return null;

  const { integrity, certificate, events } = audit;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="saas-icon-pill h-8 w-8">
              <History className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Append-Only Audit Trail</CardTitle>
              <CardDescription>SHA-256 hash-chained events</CardDescription>
            </div>
          </div>

          {integrity?.valid ? (
            <Badge variant="success">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Hash Chain Verified ({integrity.checkedCount} events)
            </Badge>
          ) : (
            <Badge variant="destructive">
              <ShieldAlert className="h-3.5 w-3.5" />
              Integrity Mismatch
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {certificate ? (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-success-border bg-success-soft p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-success">
                <Award className="h-4 w-4" />
                Completion Certificate Issued: {certificate.certificateNumber}
              </div>
              <p className="text-xs text-foreground/80">
                {new Date(certificate.issuedAt).toLocaleString()} • Provider Validated:{' '}
                {certificate.providerValidated ? 'Yes (ESP)' : 'No (Drawn/Typed Electronic)'}
              </p>
            </div>
            {onDownloadCertificate ? (
              <Button size="sm" variant="outline" onClick={onDownloadCertificate}>
                Download Certificate PDF
              </Button>
            ) : null}
          </div>
        ) : null}

        {events.length === 0 ? (
          <p className="text-xs text-muted-foreground">No audit events recorded yet.</p>
        ) : (
          <div className="divide-y divide-border rounded-md border border-border">
            {events.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{ev.eventType}</Badge>
                    <span className="font-semibold text-foreground">
                      {ev.actorLabel || ev.actorType}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {ev.eventHash.slice(0, 20)}...
                    {ev.ipAddress ? ` • IP: ${ev.ipAddress}` : ''}
                  </p>
                </div>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {new Date(ev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
