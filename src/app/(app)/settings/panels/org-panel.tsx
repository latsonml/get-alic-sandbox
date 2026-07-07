'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface OrgValues {
  name: string;
  legal_name: string | null;
  timezone: string;
  address_line1: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  phone: string | null;
}

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'Pacific/Honolulu',
];

function isDirty(a: OrgValues, b: OrgValues) {
  return (Object.keys(a) as (keyof OrgValues)[]).some((k) => (a[k] ?? '') !== (b[k] ?? ''));
}

/**
 * Org profile — the legal name and address feed every outbound email footer
 * (business correspondence compliance), so they live here under Settings.
 */
export function OrgPanel({
  orgId,
  values,
  canEdit,
  onDirtyChange,
}: {
  orgId: string;
  values: OrgValues;
  canEdit: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const router = useRouter();
  const [baseline, setBaseline] = useState(values);
  const [form, setForm] = useState(values);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const dirty = isDirty(form, baseline);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  function set<K extends keyof OrgValues>(key: K, value: string) {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase
      .from('organizations')
      .update({
        name: form.name,
        legal_name: form.legal_name || null,
        timezone: form.timezone,
        address_line1: form.address_line1 || null,
        city: form.city || null,
        state: form.state || null,
        postal_code: form.postal_code || null,
        phone: form.phone || null,
      })
      .eq('id', orgId);
    setBusy(false);
    if (error) {
      toast.error('Could not save — admin role required.');
      return;
    }
    setBaseline(form);
    setSaved(true);
    router.refresh();
  }

  return (
    <div>
      <p className="text-sm text-ink-muted">
        Legal name and address appear in the footer of every chase and reconciliation email.
        Timezone drives scheduled sends and daily jobs.
      </p>

      <form onSubmit={save} className="mt-6 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="org-name">Display name</Label>
            <Input
              id="org-name"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              disabled={!canEdit}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="org-legal">Legal name (email footers)</Label>
            <Input
              id="org-legal"
              value={form.legal_name ?? ''}
              onChange={(e) => set('legal_name', e.target.value)}
              disabled={!canEdit}
              placeholder="Harbor & Main LLC"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="org-tz">Timezone (scheduled sends, daily jobs)</Label>
          <select
            id="org-tz"
            value={form.timezone}
            onChange={(e) => set('timezone', e.target.value)}
            disabled={!canEdit}
            className="h-10 w-full rounded-xl border border-stroke bg-white px-3 text-sm"
          >
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="org-addr">Street address</Label>
          <Input
            id="org-addr"
            value={form.address_line1 ?? ''}
            onChange={(e) => set('address_line1', e.target.value)}
            disabled={!canEdit}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="org-city">City</Label>
            <Input
              id="org-city"
              value={form.city ?? ''}
              onChange={(e) => set('city', e.target.value)}
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="org-state">State</Label>
            <Input
              id="org-state"
              value={form.state ?? ''}
              onChange={(e) => set('state', e.target.value)}
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="org-zip">ZIP</Label>
            <Input
              id="org-zip"
              value={form.postal_code ?? ''}
              onChange={(e) => set('postal_code', e.target.value)}
              disabled={!canEdit}
            />
          </div>
        </div>

        {canEdit && (
          <div className="flex items-center gap-3 pt-1">
            <Button type="submit" variant="primary" size="sm" disabled={busy || !dirty}>
              {busy ? 'Saving…' : 'Save changes'}
            </Button>
            {saved && !dirty && (
              <span className="inline-flex items-center gap-1 text-sm text-ink-muted" role="status">
                <Check className="h-3.5 w-3.5" aria-hidden /> Saved
              </span>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
