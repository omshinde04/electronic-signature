'use client';

import { useState } from 'react';
import { Bell, Plus, Send, Trash2, Users } from 'lucide-react';
import { apiFetch } from '@/lib/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

const RECIPIENT_BADGE = {
  PENDING: 'secondary',
  SENT: 'default',
  VIEWED: 'warning',
  SIGNED: 'success',
  DECLINED: 'destructive',
  EXPIRED: 'destructive',
};

const COUNTRY_CODES = [
  { code: '+91', label: 'IN +91' },
  { code: '+1', label: 'US +1' },
  { code: '+44', label: 'UK +44' },
  { code: '+971', label: 'UAE +971' },
  { code: '+65', label: 'SG +65' },
  { code: '+61', label: 'AU +61' },
  { code: '+49', label: 'DE +49' },
  { code: '+33', label: 'FR +33' },
  { code: '+81', label: 'JP +81' },
  { code: '+966', label: 'SA +966' },
];

const SORTED_COUNTRY_CODES = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length);

function splitPhoneNumber(fullPhone) {
  const raw = String(fullPhone || '').trim();
  if (!raw) {
    return { phoneCountryCode: '+91', phoneNumber: '' };
  }
  const matched = SORTED_COUNTRY_CODES.find((c) => raw.startsWith(c.code));
  if (matched) {
    return {
      phoneCountryCode: matched.code,
      phoneNumber: raw.slice(matched.code.length).replace(/\D/g, ''),
    };
  }
  return {
    phoneCountryCode: '+91',
    phoneNumber: raw.replace(/\D/g, ''),
  };
}

function formatCombinedPhone(countryCode, rawNumber) {
  const digits = String(rawNumber || '').replace(/\D/g, '');
  if (!digits) return undefined;
  return `${countryCode || '+91'}${digits}`;
}

function createEmptyRecipient(order) {
  return {
    name: '',
    email: '',
    phoneCountryCode: '+91',
    phoneNumber: '',
    roleLabel: 'Signer',
    signingOrder: order,
    authMethod: 'MAGIC_LINK',
    signatureMethod: 'DRAWN',
  };
}

/**
 * Configures sequential/parallel recipients on DRAFT documents and tracks/reminds active signers.
 */
export function WorkflowManager({ doc, canEdit, onRefresh }) {
  const [signingMode, setSigningMode] = useState(doc.signingMode || 'SEQUENTIAL');
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [recipients, setRecipients] = useState(
    doc.recipients?.length > 0
      ? doc.recipients.map((r) => {
          const parsedPhone = splitPhoneNumber(r.phone);
          return {
            name: r.name,
            email: r.email,
            phoneCountryCode: parsedPhone.phoneCountryCode,
            phoneNumber: parsedPhone.phoneNumber,
            roleLabel: r.roleLabel || 'Signer',
            signingOrder: r.signingOrder,
            authMethod: r.authMethod,
            signatureMethod: r.signatureMethod,
          };
        })
      : [createEmptyRecipient(1)]
  );
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');

  const isDraft = doc.status === 'DRAFT';

  function updateRecipient(index, field, value) {
    setRecipients((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  }

  function handlePhoneNumberChange(index, rawValue) {
    const trimmed = rawValue.trim();
    if (trimmed.startsWith('+')) {
      const parsed = splitPhoneNumber(trimmed);
      setRecipients((prev) =>
        prev.map((item, idx) =>
          idx === index
            ? {
                ...item,
                phoneCountryCode: parsed.phoneCountryCode,
                phoneNumber: parsed.phoneNumber,
              }
            : item
        )
      );
      return;
    }
    updateRecipient(index, 'phoneNumber', rawValue.replace(/\D/g, ''));
  }

  function buildRecipientsPayload() {
    return recipients.map((r, idx) => ({
      name: r.name,
      email: r.email,
      phone: formatCombinedPhone(r.phoneCountryCode, r.phoneNumber),
      roleLabel: r.roleLabel,
      signingOrder: signingMode === 'PARALLEL' ? 1 : Number(r.signingOrder) || idx + 1,
      authMethod: r.authMethod,
      signatureMethod: r.signatureMethod,
    }));
  }

  async function handleSaveRecipients(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setStatusMessage('');
    try {
      await apiFetch(`/api/documents/${doc.id}/recipients`, {
        method: 'PUT',
        body: {
          signingMode,
          recipients: buildRecipientsPayload(),
        },
      });
      setStatusMessage('Recipients saved. Ready to send.');
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSendDocument() {
    setBusy(true);
    setError('');
    setStatusMessage('');
    try {
      // Persist latest recipient draft edits right before sending if configured
      await apiFetch(`/api/documents/${doc.id}/recipients`, {
        method: 'PUT',
        body: {
          signingMode,
          recipients: buildRecipientsPayload(),
        },
      });
      await apiFetch(`/api/documents/${doc.id}/send`, {
        method: 'POST',
        body: { expiresInHours: Number(expiresInHours) || 168 },
      });
      setStatusMessage('Document sent! Invitations queued to Mailpit / backend console.');
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemind(recipientId) {
    setBusy(true);
    setError('');
    setStatusMessage('');
    try {
      await apiFetch(`/api/documents/${doc.id}/recipients/${recipientId}/remind`, {
        method: 'POST',
      });
      setStatusMessage('Reminder queued with a fresh magic link.');
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-2.5 space-y-0 pb-3">
        <div className="saas-icon-pill h-8 w-8">
          <Users className="h-4 w-4" />
        </div>
        <div>
          <CardTitle>Signing Workflow</CardTitle>
          <CardDescription>
            {isDraft
              ? 'Sequential or parallel recipients'
              : `${doc.signingMode}${
                  doc.expiresAt ? ` • Expires ${new Date(doc.expiresAt).toLocaleDateString()}` : ''
                }`}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div className="rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        ) : null}
        {statusMessage ? (
          <div className="rounded-md border border-success-border bg-success-soft px-3 py-2 text-xs text-success">
            {statusMessage}
          </div>
        ) : null}

        {isDraft && canEdit ? (
          <form onSubmit={handleSaveRecipients} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1 sm:col-span-7">
                <Label>Signing Order</Label>
                <Select
                  value={signingMode}
                  onChange={(e) => setSigningMode(e.target.value)}
                >
                  <option value="SEQUENTIAL">Sequential (1 → 2 → 3)</option>
                  <option value="PARALLEL">Parallel (All at once)</option>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-5">
                <Label>Link Expiry (Hours)</Label>
                <Input
                  type="number"
                  min={1}
                  max={720}
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-3">
              {recipients.map((rec, idx) => {
                const otpRequired = ['SMS_OTP', 'MAGIC_LINK_AND_OTP'].includes(rec.authMethod);
                return (
                  <div
                    key={idx}
                    className="rounded-lg border border-border bg-muted/40 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">
                        Recipient #{idx + 1}
                      </span>
                      {recipients.length > 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setRecipients((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-destructive hover:opacity-80"
                          aria-label="Remove recipient"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>

                    <div className="grid gap-2">
                      <Input
                        required
                        placeholder="Full Name"
                        value={rec.name}
                        onChange={(e) => updateRecipient(idx, 'name', e.target.value)}
                      />
                      <Input
                        required
                        type="email"
                        placeholder="signer@example.com"
                        value={rec.email}
                        onChange={(e) => updateRecipient(idx, 'email', e.target.value)}
                      />
                      <div className="flex items-center gap-2">
                        <Select
                          aria-label="Country code"
                          wrapperClassName="w-[98px] shrink-0"
                          value={rec.phoneCountryCode}
                          onChange={(e) => updateRecipient(idx, 'phoneCountryCode', e.target.value)}
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.label}
                            </option>
                          ))}
                        </Select>
                        <Input
                          type="tel"
                          inputMode="numeric"
                          className="min-w-0 flex-1"
                          required={otpRequired}
                          placeholder={otpRequired ? 'Mobile (required)' : 'Mobile (optional)'}
                          value={rec.phoneNumber}
                          onChange={(e) => handlePhoneNumberChange(idx, e.target.value)}
                        />
                      </div>
                    </div>

                    {signingMode === 'SEQUENTIAL' ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min={1}
                            aria-label="Signing order"
                            className="w-[72px] shrink-0 text-center"
                            value={rec.signingOrder}
                            onChange={(e) => updateRecipient(idx, 'signingOrder', e.target.value)}
                            placeholder="Order"
                          />
                          <Select
                            aria-label="Authentication method"
                            wrapperClassName="min-w-0 flex-1"
                            value={rec.authMethod}
                            onChange={(e) => updateRecipient(idx, 'authMethod', e.target.value)}
                          >
                            <option value="MAGIC_LINK">Email Magic Link</option>
                            <option value="MAGIC_LINK_AND_OTP">Magic Link + SMS OTP</option>
                            <option value="SMS_OTP">SMS OTP</option>
                            <option value="AADHAAR_ESIGN">Aadhaar eSign (CCA ESP)</option>
                          </Select>
                        </div>
                        <Select
                          aria-label="Signature method"
                          value={rec.signatureMethod}
                          onChange={(e) => {
                            const nextSig = e.target.value;
                            updateRecipient(idx, 'signatureMethod', nextSig);
                            if (nextSig === 'AADHAAR_ESIGN') {
                              updateRecipient(idx, 'authMethod', 'AADHAAR_ESIGN');
                            } else if (rec.authMethod === 'AADHAAR_ESIGN') {
                              updateRecipient(idx, 'authMethod', 'MAGIC_LINK');
                            }
                          }}
                        >
                          <option value="DRAWN">Drawn Signature</option>
                          <option value="TYPED">Typed Signature</option>
                          <option value="AADHAAR_ESIGN">Aadhaar eSign (CCA ESP Adapter)</option>
                        </Select>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <Select
                          aria-label="Authentication method"
                          value={rec.authMethod}
                          onChange={(e) => updateRecipient(idx, 'authMethod', e.target.value)}
                        >
                          <option value="MAGIC_LINK">Email Magic Link</option>
                          <option value="MAGIC_LINK_AND_OTP">Magic Link + SMS OTP</option>
                          <option value="SMS_OTP">SMS OTP</option>
                          <option value="AADHAAR_ESIGN">Aadhaar eSign (CCA ESP)</option>
                        </Select>
                        <Select
                          aria-label="Signature method"
                          value={rec.signatureMethod}
                          onChange={(e) => {
                            const nextSig = e.target.value;
                            updateRecipient(idx, 'signatureMethod', nextSig);
                            if (nextSig === 'AADHAAR_ESIGN') {
                              updateRecipient(idx, 'authMethod', 'AADHAAR_ESIGN');
                            } else if (rec.authMethod === 'AADHAAR_ESIGN') {
                              updateRecipient(idx, 'authMethod', 'MAGIC_LINK');
                            }
                          }}
                        >
                          <option value="DRAWN">Drawn Signature</option>
                          <option value="TYPED">Typed Signature</option>
                          <option value="AADHAAR_ESIGN">Aadhaar eSign (CCA ESP Adapter)</option>
                        </Select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() =>
                setRecipients((prev) => [...prev, createEmptyRecipient(prev.length + 1)])
              }
            >
              <Plus className="h-3.5 w-3.5" />
              Add Another Recipient
            </Button>

            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
              <Button type="submit" variant="outline" disabled={busy}>
                Save Draft
              </Button>
              <Button type="button" onClick={handleSendDocument} disabled={busy}>
                <Send className="h-3.5 w-3.5" />
                {busy ? 'Sending...' : 'Send Document'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-2.5">
            {(doc.recipients || []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No recipients configured.</p>
            ) : (
              doc.recipients.map((r) => (
                <div key={r.id} className="rounded-md border border-border bg-slate-50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        {doc.signingMode === 'SEQUENTIAL' ? `#${r.signingOrder} ` : ''}
                        {r.name}
                      </p>
                      <p className="text-xs text-muted-foreground">{r.email}</p>
                    </div>
                    <Badge variant={RECIPIENT_BADGE[r.status] || 'outline'}>{r.status}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      {r.authMethod} • {r.signatureMethod}
                    </span>
                    {canEdit &&
                    ['SENT', 'IN_PROGRESS'].includes(doc.status) &&
                    ['SENT', 'VIEWED'].includes(r.status) ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={busy}
                        onClick={() => handleRemind(r.id)}
                      >
                        <Bell className="h-3 w-3" />
                        Remind ({r.reminderCount})
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
