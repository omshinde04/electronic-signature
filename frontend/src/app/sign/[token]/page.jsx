'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  CheckCircle2,
  Download,
  FileSignature,
  FileWarning,
  Lock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch, API_BASE } from '@/lib/apiClient';
import { PdfPreview } from '@/components/pdf/PdfPreview';
import { SignaturePadBox } from '@/components/signing/SignaturePadBox';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function SignerPortalPage() {
  const { token } = useParams();
  const [phase, setPhase] = useState('loading');
  const [linkSummary, setLinkSummary] = useState(null);
  const [sessionState, setSessionState] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [otpSentInfo, setOtpSentInfo] = useState(null);
  const [otpCode, setOtpCode] = useState('');

  const [showDecline, setShowDecline] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [esignResponse, setEsignResponse] = useState(null);

  const loadInitialState = useCallback(async () => {
    setPhase('loading');
    setError('');
    try {
      const inspectRes = await apiFetch(`/api/signing/links/${token}`);
      setLinkSummary(inspectRes.data);
      setPhase('inspect');
    } catch (err) {
      if (err.code === 'SIGNING_LINK_CONSUMED') {
        try {
          const activeSession = await apiFetch('/api/signing/session');
          setSessionState(activeSession.data);
          setPhase('session');
          return;
        } catch {
          // Fall through if no browser session cookie exists
        }
      }
      setError(err.message);
      setPhase('error');
    }
  }, [token]);

  useEffect(() => {
    loadInitialState();
  }, [loadInitialState]);

  async function handleVerifyMagicLink() {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`/api/signing/links/${token}/verify`, { method: 'POST' });
      setSessionState(res.data);
      setPhase('session');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp() {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/signing/session/otp/request', { method: 'POST' });
      setOtpSentInfo(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/signing/session/otp/verify', {
        method: 'POST',
        body: { code: otpCode.trim() },
      });
      setSessionState(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitSignature(payload) {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/signing/session/sign', {
        method: 'POST',
        body: payload,
      });
      setSessionState(res.data.state);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDecline(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/signing/session/decline', {
        method: 'POST',
        body: { reason: declineReason.trim() },
      });
      setSessionState(res.data);
      setShowDecline(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleInitiateAadhaarEsign() {
    setBusy(true);
    setError('');
    setEsignResponse(null);
    try {
      const res = await apiFetch('/api/signing/session/esign/initiate', { method: 'POST' });
      setEsignResponse(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-background">
      <header className="saas-header sticky top-0 z-20">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-white shadow-sm">
              <FileSignature className="h-4 w-4" />
            </div>
            <span className="text-sm font-bold text-foreground">Arobix Sign • Secure Signing</span>
          </div>
          <Badge variant="success">
            <Lock className="h-3 w-3" />
            Encrypted Session
          </Badge>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-10">
        {phase === 'loading' ? (
          <Card className="mx-auto max-w-lg">
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Verifying signing invitation...
            </CardContent>
          </Card>
        ) : phase === 'error' ? (
          <Card className="mx-auto max-w-lg border-destructive-border">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <FileWarning className="h-5 w-5" />
                Signing Link Unavailable
              </CardTitle>
              <CardDescription>{error}</CardDescription>
            </CardHeader>
          </Card>
        ) : phase === 'inspect' && linkSummary ? (
          <Card className="mx-auto max-w-xl">
            <CardHeader>
              <Badge className="w-fit">{linkSummary.document.organizationName}</Badge>
              <CardTitle className="mt-2 text-xl">{linkSummary.document.title}</CardTitle>
              <CardDescription>
                Recipient: <strong>{linkSummary.recipient.name}</strong> ({linkSummary.recipient.emailMasked})
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {linkSummary.document.message ? (
                <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-foreground">
                  {linkSummary.document.message}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-md border border-border p-3">
                  <span className="text-muted-foreground">Authentication</span>
                  <p className="mt-1 font-semibold text-foreground">{linkSummary.recipient.authMethod}</p>
                </div>
                <div className="rounded-md border border-border p-3">
                  <span className="text-muted-foreground">Signature Type</span>
                  <p className="mt-1 font-semibold text-foreground">{linkSummary.recipient.signatureMethod}</p>
                </div>
              </div>

              {error ? (
                <div className="rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-xs text-destructive">
                  {error}
                </div>
              ) : null}

              {!linkSummary.recipient.isEligibleToSign ? (
                <div className="rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-xs text-warning">
                  This signing turn is currently locked or inactive.
                </div>
              ) : (
                <Button onClick={handleVerifyMagicLink} className="w-full" size="lg" disabled={busy}>
                  <ShieldCheck className="h-4 w-4" />
                  {busy ? 'Opening Document...' : 'Verify & Open Document'}
                </Button>
              )}
            </CardContent>
          </Card>
        ) : phase === 'session' && sessionState ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="saas-page-title">{sessionState.document.title}</h1>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {sessionState.document.organizationName} • {sessionState.recipient.name}
                </p>
              </div>
              <Badge variant={sessionState.document.status === 'COMPLETED' ? 'success' : 'default'}>
                {sessionState.document.status}
              </Badge>
            </div>

            {error ? (
              <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
                {error}
              </div>
            ) : null}

            {sessionState.document.status === 'DECLINED' ||
            sessionState.recipient.status === 'DECLINED' ? (
              <Card className="border-destructive-border">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-destructive">
                    <XCircle className="h-5 w-5" />
                    Document Declined
                  </CardTitle>
                  <CardDescription>This signing workflow is closed.</CardDescription>
                </CardHeader>
              </Card>
            ) : sessionState.recipient.status === 'SIGNED' ? (
              <Card className="border-success-border">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-success">
                    <CheckCircle2 className="h-5 w-5" />
                    Signature Recorded
                  </CardTitle>
                  <CardDescription>
                    {sessionState.document.status === 'COMPLETED'
                      ? 'All required parties have signed. Your completed PDF and certificate are ready.'
                      : 'Waiting on remaining recipient(s) to complete.'}
                  </CardDescription>
                </CardHeader>
                {sessionState.document.hasCompletedPdf ? (
                  <CardContent className="flex flex-wrap gap-3">
                    <a
                      href={`${API_BASE}/api/signing/session/pdf?download=1`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Button>
                        <Download className="h-4 w-4" />
                        Download Completed PDF
                      </Button>
                    </a>
                    {sessionState.document.status === 'COMPLETED' ? (
                      <a
                        href={`${API_BASE}/api/signing/session/certificate`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Button variant="outline">
                          <Download className="h-4 w-4" />
                          Download Completion Certificate
                        </Button>
                      </a>
                    ) : null}
                  </CardContent>
                ) : null}
              </Card>
            ) : sessionState.recipient.otpRequired && !sessionState.recipient.otpVerified ? (
              <Card className="mx-auto max-w-md">
                <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-3">
                  <div className="saas-icon-pill">
                    <Lock className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle>SMS OTP Verification</CardTitle>
                    <CardDescription>Verify {sessionState.recipient.phoneMasked}</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={handleRequestOtp}
                    disabled={busy}
                  >
                    {otpSentInfo ? 'Resend OTP Code' : 'Send 6-Digit OTP'}
                  </Button>

                  {otpSentInfo ? (
                    <div className="rounded-md border border-border bg-muted/50 p-3 text-xs text-foreground">
                      Dispatched via <strong>{otpSentInfo.smsDriver}</strong> to{' '}
                      {otpSentInfo.phoneMasked}.
                    </div>
                  ) : null}

                  <form onSubmit={handleVerifyOtp} className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="otpInput">6-Digit Code</Label>
                      <Input
                        id="otpInput"
                        maxLength={6}
                        placeholder="123456"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={busy || otpCode.length < 6}>
                      Verify OTP & Unlock Document
                    </Button>
                  </form>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-6 xl:grid-cols-12">
                <div className="min-w-0 xl:col-span-7">
                  <PdfPreview url={`${API_BASE}/api/signing/session/pdf`} />
                </div>

                <div className="min-w-0 space-y-4 xl:col-span-5">
                  <Card>
                    <CardHeader>
                      <CardTitle>
                        {sessionState.recipient.signatureMethod === 'AADHAAR_ESIGN'
                          ? 'Aadhaar eSign (Licensed CCA ESP)'
                          : 'Apply Your Signature'}
                      </CardTitle>
                      <CardDescription>
                        {sessionState.recipient.signatureMethod === 'AADHAAR_ESIGN'
                          ? 'Requires authorized CCA eSign provider.'
                          : 'Draw or type your signature below.'}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      {sessionState.recipient.signatureMethod === 'AADHAAR_ESIGN' ? (
                        <div className="space-y-3">
                          <div className="rounded-md border border-warning-border bg-warning-soft p-3 text-xs text-warning">
                            CCA ASP → Licensed ESP model. Requires Client ESP onboarding & certificates.
                          </div>
                          {esignResponse ? (
                            <div className="rounded-md border border-border bg-muted/50 p-3 text-xs space-y-1">
                              <p className="font-semibold">
                                Status: {esignResponse.transaction?.status} ({esignResponse.initiation?.mode})
                              </p>
                              <p className="font-mono">Txn Ref: {esignResponse.transaction?.txnRef}</p>
                            </div>
                          ) : null}
                          <Button
                            type="button"
                            className="w-full"
                            disabled={busy}
                            onClick={handleInitiateAadhaarEsign}
                          >
                            {busy ? 'Contacting eSign Adapter...' : 'Initiate Aadhaar eSign (ESP)'}
                          </Button>
                        </div>
                      ) : (
                        <SignaturePadBox
                          defaultMethod={sessionState.recipient.signatureMethod}
                          defaultName={sessionState.recipient.name}
                          submitting={busy}
                          onSubmitSignature={handleSubmitSignature}
                        />
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardContent className="pt-5 space-y-3">
                      {!showDecline ? (
                        <Button
                          type="button"
                          variant="ghost"
                          className="w-full text-destructive hover:bg-destructive-soft hover:text-destructive"
                          onClick={() => setShowDecline(true)}
                        >
                          Decline to Sign
                        </Button>
                      ) : (
                        <form onSubmit={handleDecline} className="space-y-3">
                          <Label htmlFor="declineReason">Reason for declining</Label>
                          <Input
                            id="declineReason"
                            required
                            placeholder="Reason"
                            value={declineReason}
                            onChange={(e) => setDeclineReason(e.target.value)}
                          />
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setShowDecline(false)}
                            >
                              Cancel
                            </Button>
                            <Button type="submit" variant="destructive" size="sm" disabled={busy}>
                              Confirm Decline
                            </Button>
                          </div>
                        </form>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </main>
  );
}
