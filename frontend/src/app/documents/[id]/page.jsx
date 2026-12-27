'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Download, ShieldCheck, FileCheck2 } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { PdfPreview } from '@/components/pdf/PdfPreview';
import { WorkflowManager } from '@/components/documents/WorkflowManager';
import { AuditTrailCard } from '@/components/documents/AuditTrailCard';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch, API_BASE } from '@/lib/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const STATUS_VARIANTS = {
  DRAFT: 'secondary',
  SENT: 'default',
  IN_PROGRESS: 'warning',
  PENDING_PROVIDER: 'warning',
  COMPLETED: 'success',
  DECLINED: 'destructive',
  EXPIRED: 'destructive',
};

export default function DocumentDetailPage() {
  const { id } = useParams();
  const { session } = useAuth();
  const [doc, setDoc] = useState(null);
  const [audit, setAudit] = useState(null);
  const [selectedFileType, setSelectedFileType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const canEdit = ['OWNER', 'ADMIN'].includes(session?.role);

  const loadDoc = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [docRes, auditRes] = await Promise.all([
        apiFetch(`/api/documents/${id}`),
        apiFetch(`/api/documents/${id}/audit`),
      ]);
      const loaded = docRes.data;
      setDoc(loaded);
      setAudit(auditRes.data);
      const priority = ['COMPLETED', 'PREPARED', 'ORIGINAL', 'CERTIFICATE'];
      const preferred =
        priority.find((ft) => loaded.files.some((f) => f.fileType === ft)) ||
        loaded.files[0]?.fileType ||
        'ORIGINAL';
      setSelectedFileType(preferred);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDoc();
  }, [loadDoc]);

  const previewUrl = useMemo(() => {
    if (!doc || !selectedFileType) return '';
    return `${API_BASE}/api/documents/${doc.id}/files/${selectedFileType}`;
  }, [doc, selectedFileType]);

  async function handleSignedDownload(fileType) {
    try {
      const res = await apiFetch(`/api/documents/${doc.id}/files/${fileType}/download-link`, {
        method: 'POST',
      });
      window.open(`${API_BASE}${res.data.downloadPath}`, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <DashboardShell>
      <div className="space-y-6">
        <Link
          href="/documents"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Documents
        </Link>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading document...</p>
        ) : error && !doc ? (
          <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
            {error}
          </div>
        ) : doc ? (
          <>
            {error ? (
              <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
                {error}
              </div>
            ) : null}

            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="saas-icon-pill mt-0.5">
                  <FileCheck2 className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="saas-page-title">{doc.title}</h1>
                    <Badge variant={STATUS_VARIANTS[doc.status] || 'outline'}>{doc.status}</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {doc.createdBy?.fullName} • {doc.signingMode}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-md border border-border bg-card p-1 gap-1">
                  {doc.files.map((f) => (
                    <Button
                      key={f.id}
                      variant={selectedFileType === f.fileType ? 'default' : 'ghost'}
                      size="sm"
                      onClick={() => setSelectedFileType(f.fileType)}
                    >
                      View {f.fileType}
                    </Button>
                  ))}
                </div>
                {selectedFileType ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleSignedDownload(selectedFileType)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download {selectedFileType}
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="grid gap-6 xl:grid-cols-12">
              <div className="min-w-0 xl:col-span-7">
                {previewUrl ? <PdfPreview url={previewUrl} /> : null}
              </div>

              <div className="min-w-0 space-y-4 xl:col-span-5">
                <Card>
                  <CardHeader className="flex flex-row items-center gap-2.5 space-y-0 pb-3">
                    <div className="saas-icon-pill h-8 w-8">
                      <ShieldCheck className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle>Document Integrity</CardTitle>
                      <CardDescription>SHA-256 file digests</CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2.5 text-xs">
                    {doc.files.map((f) => (
                      <div key={f.id} className="rounded-md border border-border bg-muted/50 p-2.5">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>{f.fileType}</span>
                          <span className="tabular-nums text-muted-foreground">
                            {(f.sizeBytes / 1024).toFixed(1)} KB
                          </span>
                        </div>
                        <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
                          {f.sha256Hash}
                        </p>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <WorkflowManager doc={doc} canEdit={canEdit} onRefresh={loadDoc} />
              </div>
            </div>

            <AuditTrailCard
              audit={audit}
              onDownloadCertificate={
                doc.files.some((f) => f.fileType === 'CERTIFICATE')
                  ? () => handleSignedDownload('CERTIFICATE')
                  : null
              }
            />
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
