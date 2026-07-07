'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AuthSplitLayout } from '@/components/auth/auth-split-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authCallbackUrl } from '@/lib/auth/redirects';
import { createClient } from '@/lib/supabase/client';

export function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(() => searchParams.get('email') ?? '');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createClient();
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: authCallbackUrl('/login/reset-password'),
    });
    setLoading(false);
    if (resetError) {
      setError(resetError.message);
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <AuthSplitLayout testimonialKey="aisha">
        <div className="flex flex-col gap-2 md:gap-3">
          <h1 className="text-xl font-semibold text-ink md:text-2xl">Check your inbox</h1>
          <p className="text-base text-ink-muted">
            If an account exists for{' '}
            <span className="font-medium text-ink">{email}</span>, we sent a link to reset your
            password.
          </p>
        </div>

        <div className="flex justify-center gap-1 text-center">
          <Link
            href="/login"
            className="text-sm font-medium text-ink underline underline-offset-4 hover:text-ink/80"
          >
            Back to sign in
          </Link>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout testimonialKey="aisha">
      <div className="flex flex-col gap-2 md:gap-3">
        <h1 className="text-xl font-semibold text-ink md:text-2xl">Reset your password</h1>
        <p className="text-base text-ink-muted">
          Enter your email and we&apos;ll send you a link to choose a new password.
        </p>
      </div>

      {error && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email"
            disabled={loading}
          />
        </div>

        <Button type="submit" size="lg" variant="brand" className="w-full" disabled={loading}>
          {loading ? 'Sending…' : 'Send reset link'}
        </Button>
      </form>

      <div className="flex justify-center gap-1 text-center">
        <Link
          href="/login"
          className="text-sm font-medium text-ink underline underline-offset-4 hover:text-ink/80"
        >
          Back to sign in
        </Link>
      </div>
    </AuthSplitLayout>
  );
}
