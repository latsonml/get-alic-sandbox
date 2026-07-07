'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { formatDay } from '@/lib/format';
import { Badge } from '@/components/ui/badge';

/**
 * A/P push controls: set/adjust the planned payment date inline, and send the
 * vendor a "payment scheduled" notice.
 */
export function BillActions({
  billId,
  plannedDate,
  hasVendorEmail,
  disabled,
}: {
  billId: string;
  plannedDate: string | null;
  hasVendorEmail: boolean;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(plannedDate ?? '');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase
      .from('bills')
      .update({ planned_payment_date: date || null })
      .eq('id', billId);
    setBusy(false);
    if (error) {
      toast.error('Could not schedule the payment.');
      return;
    }
    setEditing(false);
    toast.success(date ? `Payment scheduled for ${formatDay(date)}.` : 'Schedule cleared.');
    router.refresh();
  }

  async function notifyVendor() {
    setBusy(true);
    const res = await fetch('/api/chase/ap-notice', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ billId }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      toast.error(
        body.error === 'no_vendor_email'
          ? 'No vendor email on file.'
          : body.error === 'no_planned_date'
            ? 'Schedule a payment date first.'
            : 'Could not send the notice.',
      );
      return;
    }
    toast.success('Vendor notified of the scheduled payment.');
  }

  if (editing) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="h-8 rounded-lg border border-stroke bg-white px-2 text-xs"
          aria-label="Planned payment date"
        />
        <button onClick={save} disabled={busy} className="text-xs font-medium underline-offset-2 hover:underline">
          Save
        </button>
        <button onClick={() => setEditing(false)} className="text-xs text-ink-muted underline-offset-2 hover:underline">
          Cancel
        </button>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2">
      {plannedDate ? (
        <button onClick={() => setEditing(true)} disabled={disabled} title="Change scheduled date">
          <Badge variant="brand">{formatDay(plannedDate)}</Badge>
        </button>
      ) : (
        <button
          onClick={() => setEditing(true)}
          disabled={disabled}
          className="text-xs text-ink-muted underline-offset-2 hover:underline"
        >
          Schedule
        </button>
      )}
      {plannedDate && hasVendorEmail && (
        <button
          onClick={notifyVendor}
          disabled={busy || disabled}
          className="inline-flex items-center gap-1 text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
          title="Email the vendor the scheduled date"
        >
          <Send className="h-3 w-3" /> Notify
        </button>
      )}
    </span>
  );
}
