'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import { AuthSplitLayout } from '@/components/auth/auth-split-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

export function SignupSplitForm() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createClient();
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/dashboard`,
      },
    });
    if (signUpError) {
      setError(signUpError.message);
      setLoading(false);
      return;
    }
    if (data.session) {
      router.push('/dashboard');
      router.refresh();
      return;
    }
    setAwaitingConfirm(true);
    setLoading(false);
  }

  if (awaitingConfirm) {
    return (
      <AuthSplitLayout testimonialKey="maria" progress={{ currentStep: 1 }}>
        <div className="flex flex-col gap-2 md:gap-3">
          <h1 className="text-xl font-semibold text-ink md:text-2xl">Check your inbox</h1>
          <p className="text-base text-ink-muted">
            We sent a confirmation link to{' '}
            <span className="font-medium text-ink">{email}</span>. Click it and you&apos;ll land
            right back here, signed in.
          </p>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout testimonialKey="maria" progress={{ currentStep: 1 }}>
      <div className="flex flex-col gap-2 md:gap-3">
        <h1 className="text-xl font-semibold text-ink md:text-2xl">Create your account</h1>
        <p className="text-base text-ink-muted">
          Start with cash flow intelligence and MCA reconciliation for your business.
        </p>
      </div>

      {error && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-5">
          <div className="space-y-2">
            <Label htmlFor="fullName">Name</Label>
            <Input
              id="fullName"
              autoComplete="name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter your name"
              disabled={loading}
            />
          </div>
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
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a password"
              disabled={loading}
            />
            <p className="flex items-center gap-1 text-sm text-ink-muted">
              <CheckCircle2
                className={cn(
                  'size-4 shrink-0 text-ink-muted/60',
                  password.length >= 8 && 'text-brand',
                )}
                aria-hidden="true"
              />
              Must be at least 8 characters.
            </p>
          </div>
        </div>

        <Button type="submit" size="lg" variant="brand" className="w-full" disabled={loading}>
          {loading ? 'Creating account…' : 'Create account'}
        </Button>
      </form>

      <div className="flex justify-center gap-1 text-center">
        <span className="text-sm text-ink-muted">Already have an account?</span>
        <Link
          href="/login"
          className="text-sm font-medium text-ink underline underline-offset-4 hover:text-ink/80"
        >
          Log in
        </Link>
      </div>
    </AuthSplitLayout>
  );
}
