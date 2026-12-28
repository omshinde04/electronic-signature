import Link from 'next/link';
import {
  FileSignature,
  FileCheck2,
  ShieldCheck,
  Webhook,
  ArrowRight,
  Lock,
  Award,
  CheckCircle2,
  AlertTriangle,
  PlayCircle,
  ExternalLink,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LiveBackendStatus } from '@/components/home/LiveBackendStatus';

const WORKING_FEATURES = [
  {
    title: 'Accounts, 4-Role RBAC & Tenant Isolation',
    detail: 'Register isolated orgs, invite OWNER / ADMIN / VIEWER / RECIPIENT roles, HTTP-only cookies & Argon2id auth.',
  },
  {
    title: 'Private Cloud Storage & PDF Validation',
    detail: 'Rejects spoofed/encrypted/XFA PDFs (%PDF- magic byte check), populates AcroForm templates, stores files privately in S3.',
  },
  {
    title: 'Sequential & Parallel Signing + Real Email Invites',
    detail: 'PostgreSQL row-locked (FOR UPDATE) turn order, live transactional emails via HTTPS API, reminders & expiry sweeps.',
  },
  {
    title: 'Drawn / Typed Signatures, Audit Chain & Certificates',
    detail: 'Flattens signatures into COMPLETED PDFs, maintains SHA-256 hash-chained audit logs, and issues verifiable PDF certificates.',
  },
  {
    title: 'REST API v1, Scoped Keys & HMAC Webhooks',
    detail: 'SHA-256 Bearer API keys, Idempotency-Key support, SSRF-guarded webhook delivery via BullMQ retries, and 10-doc trial quota.',
  },
];

const BOUNDARY_FEATURES = [
  {
    title: 'Aadhaar eSign (CCA Service Model)',
    badge: 'Pending ESP Onboarding',
    detail: 'Adapter & raw-body callback verifier are built, gated behind HTTP 503 until client completes licensed ESP onboarding (aspId, X.509 cert exchange, static IP whitelist). Drawn/typed signatures are never faked as Aadhaar eSign.',
  },
  {
    title: 'SMS OTP Telecom Delivery',
    badge: 'Sandbox Mode',
    detail: 'Cryptographic 6-digit OTP generation, HMAC hashing, rate limits, and 5-attempt lockout are implemented. Live Indian SMS dispatch requires client TRAI DLT Entity/Template IDs and MSG91/Twilio credentials.',
  },
  {
    title: 'Live Payment Checkout Capture',
    badge: 'Quota Live • Test Webhooks',
    detail: '14-day Trial (10 docs), atomic quota enforcement (HTTP 402), and raw-body Razorpay/Stripe webhook signature verification are live. Real payment capture awaits client merchant credentials.',
  },
];

const TEST_STEPS = [
  {
    step: '01',
    title: 'Create Workspace',
    description: 'Click Start 14-Day Free Trial to register an isolated organization with OWNER access and a 10-document trial quota.',
    actionLabel: 'Open Registration',
    href: '/register',
  },
  {
    step: '02',
    title: 'Prepare or Upload PDF',
    description: 'Open Templates to auto-fill the NDA or Offer Letter, or upload a custom PDF on Documents (try a renamed .txt file to verify 422 blocking).',
    actionLabel: 'Browse Templates',
    href: '/templates',
  },
  {
    step: '03',
    title: 'Send & Sign via Real Email',
    description: 'Pick Sequential or Parallel order, add your email (Email Magic Link + Drawn/Typed signature), send, and open the link directly from your inbox.',
    actionLabel: 'Open Documents',
    href: '/documents',
  },
  {
    step: '04',
    title: 'Verify Proof, Cert & REST API',
    description: 'Download the flattened COMPLETED PDF & Completion Certificate, inspect the SHA-256 hash chain, or generate an API key under API & Webhooks.',
    actionLabel: 'Developer Settings',
    href: '/settings/developers',
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-background saas-bg-grid">
      <header className="saas-header sticky top-0 z-20">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-white shadow-sm">
              <FileSignature className="h-4 w-4" />
            </div>
            <span className="text-sm font-bold tracking-tight text-foreground">Arobix Sign</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Link href="/login">
              <Button variant="ghost" size="sm">Sign In</Button>
            </Link>
            <Link href="/register">
              <Button size="sm">Create Organization</Button>
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-12 lg:py-16 space-y-12">
        <div className="space-y-6">
          <div className="max-w-3xl space-y-4">
            <Badge variant="default">
              <Lock className="h-3 w-3" />
              SOW No. 000123 • Production MVP Demo
            </Badge>
            <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-5xl">
              Prepare, Sign, and Verify Agreements with Cryptographic Proof
            </h1>
            <p className="text-base leading-relaxed text-muted-foreground">
              Multi-tenant B2B electronic signature SaaS with fillable AcroForm templates,
              sequential &amp; parallel signing, hash-chained audit trails, completion certificates,
              and a scoped REST API with HMAC webhooks.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link href="/register">
                <Button size="lg">
                  Start 14-Day Free Trial
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href="/login">
                <Button variant="outline" size="lg">Sign In to Workspace</Button>
              </Link>
            </div>
          </div>

          <LiveBackendStatus />
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          <Card interactive>
            <CardHeader>
              <div className="saas-icon-pill">
                <FileCheck2 className="h-4 w-4" />
              </div>
              <CardTitle className="pt-2">1. Prepare</CardTitle>
              <CardDescription>
                Upload standard PDFs or populate pre-built AcroForm templates while preserving
                immutable originals.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex items-center gap-1.5 text-xs font-medium text-primary">
              SHA-256 file integrity <ArrowRight className="h-3 w-3" />
            </CardContent>
          </Card>

          <Card interactive>
            <CardHeader>
              <div className="saas-icon-pill">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <CardTitle className="pt-2">2. Sign</CardTitle>
              <CardDescription>
                Sequential and parallel recipient workflows with real email magic links, drawn or
                typed signatures, and CCA eSign adapter boundaries.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex items-center gap-1.5 text-xs font-medium text-primary">
              Transactional state locks <ArrowRight className="h-3 w-3" />
            </CardContent>
          </Card>

          <Card interactive>
            <CardHeader>
              <div className="saas-icon-pill">
                <Webhook className="h-4 w-4" />
              </div>
              <CardTitle className="pt-2">3. Track &amp; Integrate</CardTitle>
              <CardDescription>
                Hash-chained audit trails, completion certificates, scoped API keys, and
                HMAC-signed webhook deliveries.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex items-center gap-1.5 text-xs font-medium text-primary">
              <Award className="h-3.5 w-3.5" /> Verifiable certificates
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success-soft text-success">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>What Is Live &amp; Working Right Now</CardTitle>
                <CardDescription>Backed by Neon Postgres, Redis/BullMQ, S3 &amp; Brevo API</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {WORKING_FEATURES.map((item) => (
                <div key={item.title} className="rounded-lg border border-border bg-muted/35 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">{item.title}</p>
                    <Badge variant="success">Live</Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-warning">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>External Credential Boundaries (Honest Scope)</CardTitle>
                <CardDescription>Gated by legal licensing or client accounts per SOW §10–11</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {BOUNDARY_FEATURES.map((item) => (
                <div key={item.title} className="rounded-lg border border-border bg-muted/35 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">{item.title}</p>
                    <Badge variant="warning">{item.badge}</Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-4">
            <div className="flex items-center gap-3">
              <div className="saas-icon-pill">
                <PlayCircle className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>Evaluator Quick-Test Guide (3-Minute End-to-End Flow)</CardTitle>
                <CardDescription>
                  Follow these 4 steps to verify PDF handling, real email signing, audit integrity, and REST APIs
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TEST_STEPS.map((item) => (
              <div
                key={item.step}
                className="flex flex-col justify-between rounded-lg border border-border bg-muted/30 p-4 space-y-3"
              >
                <div className="space-y-1.5">
                  <span className="inline-block font-mono text-[11px] font-bold text-primary">
                    STEP {item.step}
                  </span>
                  <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
                <Link
                  href={item.href}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  {item.actionLabel}
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
