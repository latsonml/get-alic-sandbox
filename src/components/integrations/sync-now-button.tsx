'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function SyncNowButton() {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);

  async function sync() {
    setSyncing(true);
    const res = await fetch('/api/plaid/sync', { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    setSyncing(false);
    if (!res.ok) {
      toast.error(body.error === 'no_plaid_integration'
        ? 'No bank connected yet.'
        : 'Sync failed — logged for review. Try again shortly.');
      return;
    }
    const n = (body.added ?? 0) + (body.modified ?? 0);
    toast.success(n ? `Synced — ${n} transaction${n === 1 ? '' : 's'} updated.` : 'Already up to date.');
    router.refresh();
  }

  return (
    <Button variant="secondary" size="sm" onClick={sync} disabled={syncing}>
      <RefreshCw className={cn('h-3.5 w-3.5', syncing && 'animate-spin')} />
      {syncing ? 'Syncing…' : 'Sync now'}
    </Button>
  );
}
