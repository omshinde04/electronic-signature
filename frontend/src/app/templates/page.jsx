'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FilePlus2, Files, Upload, X } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function TemplatesPage() {
  const { session } = useAuth();
  const router = useRouter();
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState('');
  const [tplFile, setTplFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [docTitle, setDocTitle] = useState('');
  const [docMessage, setDocMessage] = useState('');
  const [fieldValues, setFieldValues] = useState({});
  const [creatingDoc, setCreatingDoc] = useState(false);

  const canEdit = ['OWNER', 'ADMIN'].includes(session?.role);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/templates');
      setTemplates(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates, session?.activeOrganization?.id]);

  async function handleUploadTemplate(e) {
    e.preventDefault();
    if (!tplFile || !tplName.trim()) return;
    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('name', tplName.trim());
      if (tplCategory.trim()) formData.append('category', tplCategory.trim());
      formData.append('file', tplFile);

      await apiFetch('/api/templates', { method: 'POST', body: formData });
      setTplName('');
      setTplCategory('');
      setTplFile(null);
      await loadTemplates();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  function openUseTemplate(template) {
    setSelectedTemplate(template);
    setDocTitle(`${template.name} — ${new Date().toISOString().slice(0, 10)}`);
    setDocMessage('');
    const defaults = {};
    for (const field of template.fieldSchemaJson || []) {
      if (field.type !== 'signature') {
        defaults[field.name] = '';
      }
    }
    setFieldValues(defaults);
  }

  async function handleCreateFromTemplate(e) {
    e.preventDefault();
    if (!selectedTemplate) return;
    setCreatingDoc(true);
    setError('');
    try {
      const res = await apiFetch('/api/documents/from-template', {
        method: 'POST',
        body: {
          templateId: selectedTemplate.id,
          title: docTitle,
          message: docMessage || undefined,
          fieldValues,
        },
      });
      router.push(`/documents/${res.data.id}`);
    } catch (err) {
      setError(err.message);
      setCreatingDoc(false);
    }
  }

  return (
    <DashboardShell>
      <div className="space-y-6">
        {error ? (
          <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
            {error}
          </div>
        ) : null}

        {selectedTemplate ? (
          <Card className="border-primary/40">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
              <div className="flex items-center gap-3">
                <div className="saas-icon-pill">
                  <FilePlus2 className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle>Prepare Document from: {selectedTemplate.name}</CardTitle>
                  <CardDescription>Populate fillable PDF fields</CardDescription>
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSelectedTemplate(null)}>
                <X className="h-4 w-4" />
                Cancel
              </Button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateFromTemplate} className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="docTitle">Document Title</Label>
                    <Input
                      id="docTitle"
                      required
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="docMessage">Note to Recipients (optional)</Label>
                    <Input
                      id="docMessage"
                      placeholder="Please review and sign"
                      value={docMessage}
                      onChange={(e) => setDocMessage(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {(selectedTemplate.fieldSchemaJson || [])
                    .filter((f) => f.type !== 'signature')
                    .map((field) => (
                      <div key={field.name} className="space-y-1.5">
                        <Label htmlFor={`field-${field.name}`}>{field.label || field.name}</Label>
                        <Input
                          id={`field-${field.name}`}
                          value={fieldValues[field.name] ?? ''}
                          onChange={(e) =>
                            setFieldValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                          }
                        />
                      </div>
                    ))}
                </div>

                <div className="flex justify-end">
                  <Button type="submit" disabled={creatingDoc}>
                    {creatingDoc ? 'Generating Prepared PDF...' : 'Generate Prepared Document'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        ) : null}

        {canEdit ? (
          <Card>
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-4">
              <div className="saas-icon-pill">
                <Upload className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>Upload Organization Template</CardTitle>
                <CardDescription>Fillable AcroForm PDF</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleUploadTemplate} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="tplName">Template Name</Label>
                  <Input
                    id="tplName"
                    required
                    placeholder="Vendor MSA"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tplCategory">Category</Label>
                  <Input
                    id="tplCategory"
                    placeholder="Procurement"
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tplFile">Standard PDF</Label>
                  <Input
                    id="tplFile"
                    type="file"
                    accept="application/pdf,.pdf"
                    required
                    onChange={(e) => setTplFile(e.target.files?.[0] || null)}
                  />
                </div>
                <Button type="submit" disabled={uploading}>
                  {uploading ? 'Uploading...' : 'Save Template'}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading templates...</p>
        ) : templates.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No templates available.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {templates.map((tpl) => {
              const fields = tpl.fieldSchemaJson || [];
              const fillableCount = fields.filter((f) => f.type !== 'signature').length;
              const sigCount = fields.filter((f) => f.type === 'signature').length;

              return (
                <Card key={tpl.id} interactive>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="saas-icon-pill mt-0.5">
                          <Files className="h-4 w-4" />
                        </div>
                        <div>
                          <CardTitle>{tpl.name}</CardTitle>
                          <CardDescription className="mt-1">
                            {tpl.description || 'Fillable PDF template'}
                          </CardDescription>
                        </div>
                      </div>
                      <Badge variant={tpl.isSystem ? 'default' : 'secondary'}>
                        {tpl.isSystem ? 'Pre-Built' : 'Org'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between gap-4 pt-1">
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <Badge variant="outline">{tpl.category || 'General'}</Badge>
                      <Badge variant="outline">{fillableCount} fields</Badge>
                      <Badge variant="outline">{sigCount} signature slots</Badge>
                    </div>
                    {canEdit ? (
                      <Button size="sm" onClick={() => openUseTemplate(tpl)}>
                        <FilePlus2 className="h-3.5 w-3.5" />
                        Use Template
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
