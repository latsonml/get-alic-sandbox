'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { usePlaidLink } from 'react-plaid-link';
import { toast } from 'sonner';
import { Landmark, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Full Plaid Link flow: fetch link token on demand → open Link → exchange →
 * initial sync. If demo data is still present, offers the one-confirmation
 * clear the spec requires.
 */
export function PlaidConnectButton({
  integrationsEnabled,
  variant = 'brand',
  size = 'md',
  label = 'Connect bank account',
  showIcon = true,
}: {
  integrationsEnabled: boolean;
  variant?: 'brand' | 'primary' | 'secondary';
  size?: 'sm' | 'md';
  label?: string;
  showIcon?: boolean;
}) {
  const router = useRouter();
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSuccess = useCallback(
    async (publicToken: string) => {
      setBusy(true);
      const res = await fetch('/api/plaid/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ public_token: publicToken }),
      });
      const body = await res.json().catch(() => ({}));
      setBusy(false);
      setLinkToken(null);
      if (!res.ok) {
        toast.error('Bank connection failed — nothing was saved. Try again.');
        return;
      }
      toast.success(`Bank connected — ${body.added ?? 0} transactions imported.`);
      if (body.demoDataPresent && body.orgId) {
        const clear = window.confirm(
          'Real bank data is connected. Clear the demo data now? (Recommended — this removes all sample accounts, invoices, and the sample advance.)',
        );
        if (clear) {
          const supabase = createClient();
          const { error } = await supabase.rpc('clear_demo_data', { p_org: body.orgId });
          if (error) toast.error('Could not clear demo data — you can retry from Settings.');
          else toast.success('Demo data cleared. You’re running on live data now.');
        }
      }
      router.refresh();
    },
    [router],
  );

  const { open, ready } = usePlaidLink({
    token: linkToken,
    onSuccess,
    onExit: () => setBusy(false),
  });

  async function start() {
    if (!integrationsEnabled) return;
    setBusy(true);
    const res = await fetch('/api/plaid/link-token', { method: 'POST' });
    if (!res.ok) {
      setBusy(false);
      toast.error(
        res.status === 402
          ? 'Connecting real accounts requires an active plan.'
          : 'Could not start the bank connection. Try again shortly.',
      );
      return;
    }
    const { link_token } = await res.json();
    setLinkToken(link_token);
    setBusy(false);
  }

  // once the token is set and Link is ready, open it
  if (linkToken && ready && !busy) {
    open();
  }

  if (!integrationsEnabled) {
    return (
      <Link href="/upgrade" className={cn(buttonVariants({ variant: 'secondary', size: 'md' }))}>
        <Landmark className="h-4 w-4" /> {label} — unlock with a plan
      </Link>
    );
  }

  return (
    <Button variant={variant} size={size} onClick={start} disabled={busy}>
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        showIcon && <Landmark className="h-4 w-4" />
      )}
      {label}
    </Button>
  );
}
