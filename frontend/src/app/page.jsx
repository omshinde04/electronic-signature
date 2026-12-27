import Link from 'next/link';
import {
  FileSignature,
  FileCheck2,
  ShieldCheck,
  Webhook,
  ArrowRight,
  Lock,
  Award,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default function HomePage() {
  return (
    <main className="min-h-screen bg-background saas-bg-grid">
      <header className="saas-header sticky top-0 z-20">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-6">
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

      <section className="mx-auto max-w-6xl px-6 py-16 lg:py-20">
        <div className="max-w-2xl space-y-5">
          <Badge variant="default">
            <Lock className="h-3 w-3" />
            Enterprise Electronic Signature SaaS
          </Badge>
          <h1 className="text-4xl font-extrabold tracking-tight text-foreground sm:text-5xl">
            Prepare, Sign, and Verify Agreements with Cryptographic Proof
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground">
            Send fillable PDF agreements, orchestrate sequential or parallel signers, and issue
            hash-chained audit trails and completion certificates with REST APIs and webhooks.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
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

        <div className="mt-14 grid gap-5 md:grid-cols-3">
          <Card interactive>
            <CardHeader>
              <div className="saas-icon-pill">
                <FileCheck2 className="h-4 w-4" />
              </div>
              <CardTitle className="pt-2">Prepare</CardTitle>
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
              <CardTitle className="pt-2">Sign</CardTitle>
              <CardDescription>
                Sequential and parallel recipient workflows with magic links, SMS OTP, drawn or
                typed signatures, and CCA eSign adapters.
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
              <CardTitle className="pt-2">Track & Integrate</CardTitle>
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
      </section>
    </main>
  );
}
