'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { formatCents } from '@/lib/utils';
import { formatDay } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface ManualItemRow {
  id: string;
  name: string;
  amount_cents: number;
  item_date: string;
  recurrence: string;
  end_date: string | null;
}

/** User-added forecast items (one-time or recurring), recomputed on change. */
export function ManualItems({ orgId, items }: { orgId: string; items: ManualItemRow[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<'out' | 'in'>('out');
  const [date, setDate] = useState('');
  const [recurrence, setRecurrence] = useState('none');

  async function recompute() {
    await fetch('/api/forecast/recompute', { method: 'POST' });
    router.refresh();
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const dollars = Number(amount);
    if (!name || !date || !Number.isFinite(dollars) || dollars <= 0) return;
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.from('manual_forecast_items').insert({
      organization_id: orgId,
      name,
      amount_cents: Math.round(dollars * 100) * (direction === 'out' ? -1 : 1),
      item_date: date,
      recurrence,
    });
    if (error) {
      toast.error('Could not add the item.');
      setBusy(false);
      return;
    }
    setName('');
    setAmount('');
    setDate('');
    setRecurrence('none');
    setAdding(false);
    await recompute();
    setBusy(false);
    toast.success('Added — forecast updated.');
  }

  async function remove(id: string) {
    setBusy(true);
    const supabase = createClient();
    await supabase.from('manual_forecast_items').delete().eq('id', id);
    await recompute();
    setBusy(false);
    toast.success('Removed — forecast updated.');
  }

  return (
    <div className="rounded-2xl border border-stroke bg-white p-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold">Manual items</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Things the data can&apos;t see yet — a planned purchase, expected check, tax bill.
          </p>
        </div>
        {!adding && (
          <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5" /> Add item
          </Button>
        )}
      </div>

      {adding && (
        <form onSubmit={add} className="mt-4 grid gap-3 rounded-xl bg-offwhite p-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="mi-name">Description</Label>
            <Input id="mi-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Quarterly tax payment" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mi-amount">Amount (USD)</Label>
            <div className="flex gap-2">
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as 'out' | 'in')}
                className="h-10 rounded-xl border border-stroke bg-white px-2 text-sm"
                aria-label="Direction"
              >
                <option value="out">− Out</option>
                <option value="in">+ In</option>
              </select>
              <Input id="mi-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="5000" required />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mi-date">Date</Label>
            <Input id="mi-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mi-rec">Repeats</Label>
            <select
              id="mi-rec"
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value)}
              className="h-10 w-full rounded-xl border border-stroke bg-white px-3 text-sm"
            >
              <option value="none">Never</option>
              <option value="weekly">Weekly</option>
              <option value="biweekly">Every 2 weeks</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit" variant="brand" disabled={busy}>
              {busy ? 'Saving…' : 'Add to forecast'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {items.length > 0 ? (
        <ul className="mt-4 divide-y divide-stroke/70">
          {items.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{m.name}</p>
                <p className="text-xs text-ink-muted">
                  {formatDay(m.item_date)}
                  {m.recurrence !== 'none' && ` · repeats ${m.recurrence}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="money font-medium">
                  {m.amount_cents > 0 ? '+' : ''}
                  {formatCents(m.amount_cents)}
                </span>
                <button
                  onClick={() => remove(m.id)}
                  disabled={busy}
                  className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger"
                  aria-label={`Remove ${m.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        !adding && (
          <p className="mt-4 text-sm text-ink-muted">Nothing yet — the forecast runs purely on live data.</p>
        )
      )}
    </div>
  );
}
