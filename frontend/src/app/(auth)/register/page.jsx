'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FileSignature, Building2, ArrowRight } from 'lucide-react';
import { apiFetch } from '@/lib/apiClient';
import { useAuth } from '@/components/providers/AuthProvider';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  organizationName: z.string().trim().min(2, 'Organization name is required'),
  email: z.string().trim().email('Enter a valid work email'),
  password: z
    .string()
    .min(8, 'At least 8 characters')
    .regex(/[A-Z]/, 'Include an uppercase letter')
    .regex(/[a-z]/, 'Include a lowercase letter')
    .regex(/[0-9]/, 'Include a number'),
});

export default function RegisterPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
  });

  async function onSubmit(values) {
    setServerError('');
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: values,
      });
      setSession(res.data);
      router.push('/dashboard');
    } catch (err) {
      setServerError(err.message || 'Unable to create organization');
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background saas-bg-grid px-4 py-10">
      <Link href="/" className="mb-6 flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-white shadow-sm">
          <FileSignature className="h-4 w-4" />
        </div>
        <span className="text-base font-bold tracking-tight text-foreground">Arobix Sign</span>
      </Link>

      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            <Building2 className="h-3.5 w-3.5" />
            14-Day Free Trial
          </div>
          <CardTitle className="text-xl">Create your organization</CardTitle>
          <CardDescription>Provision your isolated workspace and Owner account.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {serverError ? (
              <div className="rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-xs font-medium text-destructive">
                {serverError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="fullName">Full Name</Label>
              <Input id="fullName" placeholder="Karaan Handa" {...register('fullName')} />
              {errors.fullName ? <p className="text-xs text-destructive">{errors.fullName.message}</p> : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="organizationName">Organization Name</Label>
              <Input id="organizationName" placeholder="K9Arobix" {...register('organizationName')} />
              {errors.organizationName ? (
                <p className="text-xs text-destructive">{errors.organizationName.message}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email">Work Email</Label>
              <Input id="email" type="email" placeholder="owner@k9arobix.com" {...register('email')} />
              {errors.email ? <p className="text-xs text-destructive">{errors.email.message}</p> : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" placeholder="Min 8 chars, upper, lower, number" {...register('password')} />
              {errors.password ? <p className="text-xs text-destructive">{errors.password.message}</p> : null}
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Creating workspace...' : 'Create Workspace'}
              <ArrowRight className="h-4 w-4" />
            </Button>

            <p className="text-center text-xs text-muted-foreground pt-1">
              Already have an account?{' '}
              <Link href="/login" className="font-semibold text-primary hover:underline">
                Sign in
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
