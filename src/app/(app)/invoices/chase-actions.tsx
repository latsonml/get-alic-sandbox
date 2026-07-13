'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Lock } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface EnrollmentInfo {
  id: string;
  status: string;
  current_step: number;
  next_send_at: string | null;
}

/** Per-invoice chase controls: start / pause / resume / mark replied. */
export function ChaseActions({
  invoiceId,
  enrollment,
  disabled,
  arChaseEnabled = true,
}: {
  invoiceId: string;
  enrollment: EnrollmentInfo | null;
  disabled?: boolean;
  /** When false (free tier), the start control becomes an upgrade prompt. */
  arChaseEnabled?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Free tier: chasing is the paid unlock — send the user to subscribe rather
  // than firing a request the server will reject with feature_locked.
  if (!arChaseEnabled && (!enrollment || ['completed', 'paid', 'cancelled'].includes(enrollment.status))) {
    return (
      <Link
        href="/upgrade"
        className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'gap-1.5')}
        title="Automated chasing is a paid feature"
      >
        <Lock className="h-3.5 w-3.5" aria-hidden /> Turn on chasing
      </Link>
    );
  }

  async function start() {
    setBusy(true);
    const res = await fetch('/api/chase/enroll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ invoiceId }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      toast.error(
        body.error === 'already_enrolled'
          ? 'Already being chased.'
          : body.error === 'feature_locked'
            ? 'Chasing unlocks with a plan.'
            : 'Could not start the sequence.',
      );
      return;
    }
    toast.success('Chase sequence started.');
    router.refresh();
  }

  async function update(status: string, extra: Record<string, string> = {}) {
    if (!enrollment) return;
    setBusy(true);
    const supabase = createClient();
    await supabase.from('chase_enrollments').update({ status, ...extra }).eq('id', enrollment.id);
    setBusy(false);
    router.refresh();
  }

  if (!enrollment || ['completed', 'paid', 'cancelled'].includes(enrollment.status)) {
    return (
      <Button variant="secondary" size="sm" onClick={start} disabled={busy || disabled}>
        {busy ? 'Starting…' : 'Chase'}
      </Button>
    );
  }

  if (enrollment.status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Badge variant="brand">Step {enrollment.current_step + 1} queued</Badge>
        <button
          className="text-xs text-ink-muted underline-offset-2 hover:underline"
          onClick={() => update('paused', { paused_at: new Date().toISOString() })}
          disabled={busy}
        >
          Pause
        </button>
        <button
          className="text-xs text-ink-muted underline-offset-2 hover:underline"
          onClick={() => update('replied', { replied_at: new Date().toISOString() })}
          disabled={busy}
        >
          Replied
        </button>
      </span>
    );
  }

  if (enrollment.status === 'paused') {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Badge variant="warning">Paused</Badge>
        <button
          className="text-xs text-ink-muted underline-offset-2 hover:underline"
          onClick={() => update('active')}
          disabled={busy}
        >
          Resume
        </button>
      </span>
    );
  }

  return <Badge variant="neutral">Replied</Badge>;
}
