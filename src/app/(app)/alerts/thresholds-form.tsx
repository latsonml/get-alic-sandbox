'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

interface SettingsValues {
  min_balance_cents: number;
  min_runway_days: number;
  advance_warning_days: number;
  channels: { email?: boolean; in_app?: boolean };
  enabled: boolean;
}

interface FormState {
  balanceDollars: string; // digits only, no separators
  runway: string;
  warning: string;
  email: boolean;
  inApp: boolean;
  enabled: boolean;
}

function toFormState(v: SettingsValues): FormState {
  return {
    balanceDollars: String(Math.round(v.min_balance_cents / 100)),
    runway: String(v.min_runway_days),
    warning: String(v.advance_warning_days),
    email: v.channels.email !== false,
    inApp: v.channels.in_app !== false,
    enabled: v.enabled,
  };
}

function isDirty(a: FormState, b: FormState) {
  return (Object.keys(a) as (keyof FormState)[]).some((k) => a[k] !== b[k]);
}

function formatThousands(digits: string): string {
  if (!digits) return '';
  return Number(digits).toLocaleString('en-US');
}

function ToggleSwitch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <label
      className={cn(
        'flex items-center gap-2 text-xs text-ink-muted',
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
      )}
    >
      {label}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2',
          checked ? 'bg-ink' : 'bg-stroke',
          disabled && 'pointer-events-none',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-[left]',
            checked ? 'left-[18px]' : 'left-0.5',
          )}
        />
      </button>
    </label>
  );
}

function ChannelChip({
  label,
  selected,
  onToggle,
  disabled,
}: {
  label: string;
  selected: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'rounded-xl border px-3 py-[9px] text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2',
        selected
          ? 'border-2 border-brand bg-brand-soft/40 font-medium text-ink'
          : 'border-stroke bg-white text-ink-muted hover:bg-offwhite hover:text-ink',
        disabled && 'pointer-events-none opacity-60',
      )}
    >
      {label}
    </button>
  );
}

const inputClass =
  'h-10 w-full rounded-xl border border-stroke bg-white text-sm text-ink placeholder:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-transparent disabled:cursor-not-allowed disabled:opacity-50';

export function ThresholdsForm({
  orgId,
  values,
  canEdit,
}: {
  orgId: string;
  values: SettingsValues;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [baseline, setBaseline] = useState(() => toFormState(values));
  const [form, setForm] = useState(baseline);
  const [balanceDisplay, setBalanceDisplay] = useState(() =>
    formatThousands(baseline.balanceDollars),
  );
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const dirty = isDirty(form, baseline);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: value }));
  }

  function onBalanceChange(raw: string) {
    const digits = raw.replace(/[^0-9]/g, '');
    setBalanceDisplay(digits ? formatThousands(digits) : '');
    set('balanceDollars', digits);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase
      .from('alert_settings')
      .update({
        min_balance_cents: Number(form.balanceDollars || 0) * 100,
        min_runway_days: Number(form.runway || 30),
        advance_warning_days: Number(form.warning || 14),
        channels: { email: form.email, in_app: form.inApp },
        enabled: form.enabled,
      })
      .eq('organization_id', orgId);
    if (error) {
      toast.error('Could not save — admin role required.');
      setBusy(false);
      return;
    }
    // thresholds feed the forecast buffer — re-evaluate right away
    await fetch('/api/alerts/run', { method: 'POST' }).catch(() => {});
    setBusy(false);
    setBaseline(form);
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={save} className="rounded-2xl border border-stroke bg-white p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Thresholds</h2>
        <ToggleSwitch
          label="Alerts on"
          checked={form.enabled}
          onChange={(next) => set('enabled', next)}
          disabled={!canEdit}
        />
      </div>

      <div className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="as-balance">Minimum balance</Label>
          <div className="relative">
            <span
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted"
              aria-hidden
            >
              $
            </span>
            <input
              id="as-balance"
              type="text"
              inputMode="numeric"
              value={balanceDisplay}
              onChange={(e) => onBalanceChange(e.target.value)}
              onBlur={() => setBalanceDisplay(formatThousands(form.balanceDollars))}
              disabled={!canEdit}
              className={cn(inputClass, 'money pl-7 pr-3')}
            />
          </div>
          <p className="text-xs text-ink-muted">Also drawn as the buffer line on every chart.</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="as-runway" className="whitespace-nowrap">
              Minimum runway
            </Label>
            <div className="relative">
              <input
                id="as-runway"
                type="text"
                inputMode="numeric"
                value={form.runway}
                onChange={(e) => set('runway', e.target.value.replace(/[^0-9]/g, ''))}
                disabled={!canEdit}
                className={cn(inputClass, 'money pl-3 pr-12')}
              />
              <span
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted"
                aria-hidden
              >
                days
              </span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-warning" className="whitespace-nowrap">
              Advance warning
            </Label>
            <div className="relative">
              <input
                id="as-warning"
                type="text"
                inputMode="numeric"
                value={form.warning}
                onChange={(e) => set('warning', e.target.value.replace(/[^0-9]/g, ''))}
                disabled={!canEdit}
                className={cn(inputClass, 'money pl-3 pr-12')}
              />
              <span
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted"
                aria-hidden
              >
                days
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-sm font-medium text-ink">Notify via</p>
          <div className="flex gap-2">
            <ChannelChip
              label="Email"
              selected={form.email}
              onToggle={() => set('email', !form.email)}
              disabled={!canEdit}
            />
            <ChannelChip
              label="In-app"
              selected={form.inApp}
              onToggle={() => set('inApp', !form.inApp)}
              disabled={!canEdit}
            />
          </div>
        </div>

        {canEdit ? (
          <div className="flex items-center gap-3 pt-1">
            <Button type="submit" variant="brand" size="sm" disabled={busy || !dirty}>
              {busy ? 'Saving…' : 'Save & re-check'}
            </Button>
            {saved && !dirty && (
              <span className="inline-flex items-center gap-1 text-sm text-ink-muted" role="status">
                <Check className="h-3.5 w-3.5" aria-hidden /> Saved
              </span>
            )}
          </div>
        ) : (
          <p className="text-xs text-ink-muted">Only owners and admins can change thresholds.</p>
        )}
      </div>
    </form>
  );
}
