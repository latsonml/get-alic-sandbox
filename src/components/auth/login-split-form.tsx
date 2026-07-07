'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthSplitLayout } from '@/components/auth/auth-split-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createClient } from '@/lib/supabase/client';

const AUTH_ERRORS: Record<string, string> = {
  auth: 'Sign-in failed. Please try again.',
  confirm: 'Email confirmation failed. The link may have expired.',
  reset: 'Your password reset link has expired. Request a new one below.',
};

export function LoginSplitForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const code = searchParams.get('error');
    if (code && AUTH_ERRORS[code]) {
      setError(AUTH_ERRORS[code]);
    }
  }, [searchParams]);

  const forgotHref = email.trim()
    ? `/login/forgot-password?email=${encodeURIComponent(email.trim())}`
    : '/login/forgot-password';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      setError(signInError.message);
      setLoading(false);
      return;
    }
    router.push(searchParams.get('next') ?? '/dashboard');
    router.refresh();
  }

  return (
    <AuthSplitLayout testimonialKey="aisha">
      <div className="flex flex-col gap-2 md:gap-3">
        <h1 className="text-xl font-semibold text-ink md:text-2xl">Welcome back</h1>
        <p className="text-base text-ink-muted">Sign in to your cash flow dashboard.</p>
      </div>

      {error && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
          {searchParams.get('error') === 'reset' && (
            <>
              {' '}
              <Link href={forgotHref} className="font-medium underline underline-offset-2">
                Request a new link
              </Link>
            </>
          )}
        </p>
      )}

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-5">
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
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="password">Password</Label>
              <Link
                href={forgotHref}
                className="text-sm font-medium text-ink underline underline-offset-4 hover:text-ink/80"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              disabled={loading}
            />
          </div>
        </div>

        <Button type="submit" size="lg" variant="brand" className="w-full" disabled={loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <div className="flex justify-center gap-1 text-center">
        <span className="text-sm text-ink-muted">Need an account?</span>
        <Link
          href="/"
          className="text-sm font-medium text-ink underline underline-offset-4 hover:text-ink/80"
        >
          Sign up
        </Link>
      </div>
    </AuthSplitLayout>
  );
}
