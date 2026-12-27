'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileText, Upload, ArrowRight, Filter, Files } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

const STATUS_VARIANTS = {
  DRAFT: 'secondary',
  SENT: 'default',
  IN_PROGRESS: 'warning',
  PENDING_PROVIDER: 'warning',
  COMPLETED: 'success',
  DECLINED: 'destructive',
  EXPIRED: 'destructive',
};

export default function DocumentsPage() {
  const { session } = useAuth();
  const router = useRouter();
  const [documents, setDocuments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const canUpload = ['OWNER', 'ADMIN'].includes(session?.role);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const res = await apiFetch(`/api/documents${qs}`);
      setDocuments(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments, session?.activeOrganization?.id]);

  async function handleUpload(e) {
    e.preventDefault();
    if (!file || !title.trim()) return;
    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('title', title.trim());
      if (message.trim()) formData.append('message', message.trim());
      formData.append('file', file);

      const res = await apiFetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });
      router.push(`/documents/${res.data.id}`);
    } catch (err) {
      setError(err.message);
      setUploading(false);
    }
  }

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-muted-foreground" />
            <Select
              aria-label="Filter by status"
              wrapperClassName="w-40"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="DRAFT">DRAFT</option>
              <option value="SENT">SENT</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="PENDING_PROVIDER">PENDING_PROVIDER</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="DECLINED">DECLINED</option>
              <option value="EXPIRED">EXPIRED</option>
            </Select>
          </div>
          <Link href="/templates">
              <Button variant="outline" size="sm">
                <Files className="h-3.5 w-3.5" />
                Use Pre-Built Template
              </Button>
            </Link>
        </div>

        {error ? (
          <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
            {error}
          </div>
        ) : null}

        {canUpload ? (
          <Card>
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-4">
              <div className="saas-icon-pill">
                <Upload className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>Upload PDF Document</CardTitle>
                <CardDescription>Max 15 MB • Standard unencrypted PDFs</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleUpload} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="uploadTitle">Document Title</Label>
                  <Input
                    id="uploadTitle"
                    required
                    placeholder="Service Agreement"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="uploadNote">Note (optional)</Label>
                  <Input
                    id="uploadNote"
                    placeholder="For Q1 onboarding"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="uploadPdf">PDF File</Label>
                  <Input
                    id="uploadPdf"
                    type="file"
                    accept="application/pdf,.pdf"
                    required
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </div>
                <Button type="submit" disabled={uploading}>
                  {uploading ? 'Uploading...' : 'Upload & Preview'}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader className="flex flex-row items-center gap-2.5 space-y-0 pb-3">
            <div className="saas-icon-pill h-8 w-8">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Organization Documents</CardTitle>
              <CardDescription>{documents.length} record(s)</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-6 text-sm text-muted-foreground">Loading documents...</p>
            ) : documents.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <p className="text-sm text-muted-foreground">No documents match the current filter.</p>
                <Link href="/templates">
                  <Button variant="outline" size="sm">Start from a Template</Button>
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-4 py-3.5 transition-colors hover:bg-muted/35 -mx-2 px-2 rounded-md"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="saas-icon-pill h-9 w-9 mt-0.5">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/documents/${doc.id}`}
                            className="text-sm font-semibold text-foreground hover:text-primary"
                          >
                            {doc.title}
                          </Link>
                          <Badge variant={STATUS_VARIANTS[doc.status] || 'outline'}>{doc.status}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {doc.template ? `${doc.template.name} • ` : ''}
                          {doc._count?.recipients || 0} recipient(s) •{' '}
                          {new Date(doc.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <Link href={`/documents/${doc.id}`}>
                      <Button variant="outline" size="sm">
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}
