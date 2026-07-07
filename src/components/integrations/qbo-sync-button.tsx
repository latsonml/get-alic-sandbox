'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function QboSyncButton() {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);

  async function sync() {
    setSyncing(true);
    const res = await fetch('/api/qbo/sync', { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    setSyncing(false);
    if (!res.ok) {
      toast.error(
        body.reauth
          ? 'QuickBooks needs to be reconnected.'
          : body.error === 'no_qbo_integration'
            ? 'QuickBooks isn’t connected yet.'
            : 'Sync failed — try again shortly.',
      );
      return;
    }
    toast.success(`Synced ${body.invoices} invoices and ${body.bills} bills.`);
    router.refresh();
  }

  return (
    <Button variant="secondary" size="sm" onClick={sync} disabled={syncing}>
      <RefreshCw className={cn('h-3.5 w-3.5', syncing && 'animate-spin')} />
      {syncing ? 'Syncing…' : 'Sync now'}
    </Button>
  );
}
