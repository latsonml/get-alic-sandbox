'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import type { ForecastEvent } from '../../../../supabase/functions/_shared/forecast-engine.ts';
import {
  compareScenarios,
  type ScenarioItem,
  type ScenarioItemType,
} from '../../../../supabase/functions/_shared/scenario-engine.ts';
import { formatCents, cn } from '@/lib/utils';
import { formatDay } from '@/lib/format';
import { AnimatedMoney } from '@/components/motion/animated-money';
import { ForecastChart, type ForecastPoint } from '@/components/charts/forecast-chart';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScenarioToggle } from './scenario-toggle';

export interface WorkbenchScenario {
  id: string;
  name: string;
  description: string | null;
  is_enabled: boolean;
  items: ScenarioItem[];
}

interface InvoiceOption {
  id: string;
  label: string;
}

const ITEM_TYPE_LABELS: Record<ScenarioItemType, string> = {
  delayed_receivable: 'Customer pays late',
  new_expense: 'New recurring expense',
  new_hire: 'New hire(s)',
  financing_draw: 'Financing draw',
  cost_cut: 'Cut vendor spend',
  one_time_expense: 'One-time expense',
  one_time_income: 'One-time income',
};

interface DraftItem {
  itemType: ScenarioItemType;
  name: string;
  amountDollars: string;
  startDate: string;
  shiftDays: string;
  recurrence: 'none' | 'weekly' | 'biweekly' | 'monthly';
  invoiceId: string;
  percent: string;
  termMonths: string;
  aprPercent: string;
}

const EMPTY_DRAFT: DraftItem = {
  itemType: 'delayed_receivable',
  name: '',
  amountDollars: '',
  startDate: '',
  shiftDays: '30',
  recurrence: 'monthly',
  invoiceId: '',
  percent: '20',
  termMonths: '12',
  aprPercent: '12',
};

export function ScenarioWorkbench({
  orgId,
  today,
  horizonDays,
  baseBalanceCents,
  bufferCents,
  baselineEvents,
  scenarios,
  invoices,
}: {
  orgId: string;
  today: string;
  horizonDays: number;
  baseBalanceCents: number;
  bufferCents: number;
  baselineEvents: ForecastEvent[];
  scenarios: WorkbenchScenario[];
  invoices: InvoiceOption[];
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState<Record<string, boolean>>(
    Object.fromEntries(scenarios.map((s) => [s.id, s.is_enabled])),
  );
  const [building, setBuilding] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftItems, setDraftItems] = useState<DraftItem[]>([{ ...EMPTY_DRAFT }]);
  const [nlInput, setNlInput] = useState('');
  const [busy, setBusy] = useState(false);

  const activeItems = useMemo(
    () => scenarios.filter((s) => enabled[s.id]).flatMap((s) => s.items),
    [scenarios, enabled],
  );

  const comparison = useMemo(
    () =>
      compareScenarios(baseBalanceCents, baselineEvents, activeItems, today, horizonDays, bufferCents),
    [baseBalanceCents, baselineEvents, activeItems, today, horizonDays, bufferCents],
  );

  const chartData: ForecastPoint[] = useMemo(
    () =>
      comparison.baselineDays.map((d, i) => ({
        date: d.date,
        actual: d.projectedBalanceCents, // gray = baseline
        balance: comparison.scenarioDays[i]?.projectedBalanceCents, // teal = with scenarios
      })),
    [comparison],
  );

  const anyEnabled = activeItems.length > 0;

  function draftToItem(d: DraftItem, index: number): ScenarioItem {
    const cents = Math.round(Number(d.amountDollars || 0) * 100);
    return {
      id: `draft-${index}`,
      itemType: d.itemType,
      name:
        d.name ||
        (d.itemType === 'delayed_receivable'
          ? invoices.find((i) => i.id === d.invoiceId)?.label ?? 'Delayed invoice'
          : ITEM_TYPE_LABELS[d.itemType]),
      amountCents: cents || null,
      startDate: d.startDate || null,
      endDate: null,
      shiftDays: d.itemType === 'delayed_receivable' ? Number(d.shiftDays || 30) : null,
      recurrence: d.itemType === 'new_expense' ? d.recurrence : 'none',
      invoiceId: d.itemType === 'delayed_receivable' ? d.invoiceId || null : null,
      params:
        d.itemType === 'financing_draw'
          ? { termMonths: Number(d.termMonths || 12), aprPercent: Number(d.aprPercent || 12) }
          : d.itemType === 'cost_cut'
            ? { percent: Number(d.percent || 0) }
            : {},
    };
  }

  async function saveScenario() {
    if (!draftName.trim()) {
      toast.error('Give the scenario a name.');
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const { data: scenario, error } = await supabase
      .from('scenarios')
      .insert({ organization_id: orgId, name: draftName.trim(), is_enabled: true })
      .select('id')
      .single();
    if (error || !scenario) {
      toast.error('Could not save the scenario.');
      setBusy(false);
      return;
    }
    const items = draftItems.map((d, i) => draftToItem(d, i));
    const { error: itemsError } = await supabase.from('scenario_items').insert(
      items.map((it) => ({
        scenario_id: scenario.id,
        organization_id: orgId,
        item_type: it.itemType,
        name: it.name,
        amount_cents: it.amountCents,
        start_date: it.startDate,
        end_date: it.endDate,
        shift_days: it.shiftDays,
        recurrence: it.recurrence,
        invoice_id: it.invoiceId,
        params: it.params,
      })),
    );
    setBusy(false);
    if (itemsError) {
      toast.error(`Scenario saved but items failed: ${itemsError.message}`);
      return;
    }
    toast.success('Scenario saved and enabled.');
    setBuilding(false);
    setDraftName('');
    setDraftItems([{ ...EMPTY_DRAFT }]);
    router.refresh();
  }

  async function deleteScenario(id: string) {
    const supabase = createClient();
    await supabase.from('scenarios').delete().eq('id', id);
    toast.success('Scenario deleted.');
    router.refresh();
  }

  async function parseWithAi() {
    if (!nlInput.trim()) return;
    setBusy(true);
    const res = await fetch('/api/ai/parse-scenario', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ description: nlInput }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.status === 501) {
      toast.info('Plain-English scenarios need an Anthropic API key — use the builder below.');
      return;
    }
    if (!res.ok || !data.items?.length) {
      toast.error('Could not parse that — try the builder below.');
      return;
    }
    setDraftName(data.name ?? nlInput.slice(0, 60));
    setDraftItems(
      data.items.map((it: ScenarioItem) => ({
        itemType: it.itemType,
        name: it.name ?? '',
        amountDollars: it.amountCents ? String(it.amountCents / 100) : '',
        startDate: it.startDate ?? '',
        shiftDays: String(it.shiftDays ?? 30),
        recurrence: (it.recurrence ?? 'monthly') as DraftItem['recurrence'],
        invoiceId: it.invoiceId ?? '',
        percent: String((it.params?.percent as number) ?? 20),
        termMonths: String((it.params?.termMonths as number) ?? 12),
        aprPercent: String((it.params?.aprPercent as number) ?? 12),
      })),
    );
    setBuilding(true);
    toast.success('Parsed — review the items and save to apply.');
  }

  return (
    <div className="space-y-6">
      {/* summary cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-stroke bg-white p-5">
          <p className="text-xs text-ink-muted">Lowest projected {anyEnabled ? '(with scenarios)' : '(baseline)'}</p>
          <AnimatedMoney
            cents={anyEnabled ? comparison.scenarioLowest.projectedBalanceCents : comparison.baselineLowest.projectedBalanceCents}
            showCents={false}
            className={cn(
              'mt-1 block text-2xl font-semibold tracking-tight',
              (anyEnabled ? comparison.scenarioLowest : comparison.baselineLowest).projectedBalanceCents < bufferCents && 'text-danger',
            )}
          />
          <p className="mt-0.5 text-xs text-ink-muted">
            on {formatDay((anyEnabled ? comparison.scenarioLowest : comparison.baselineLowest).date)}
          </p>
        </div>
        <div className="rounded-2xl border border-stroke bg-white p-5">
          <p className="text-xs text-ink-muted">Delta vs. baseline</p>
          <p
            className={cn(
              'money mt-1 text-2xl font-semibold tracking-tight',
              comparison.deltaLowestCents < 0 ? 'text-danger' : comparison.deltaLowestCents > 0 ? 'text-ink' : 'text-ink-muted',
            )}
          >
            {anyEnabled
              ? `${comparison.deltaLowestCents > 0 ? '+' : ''}${formatCents(comparison.deltaLowestCents, { showCents: false })}`
              : '—'}
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">change in the lowest point</p>
        </div>
        <div className="rounded-2xl border border-stroke bg-white p-5">
          <p className="text-xs text-ink-muted">Shortfall timing</p>
          <p className="money mt-1 text-2xl font-semibold tracking-tight">
            {!anyEnabled || comparison.shortfallMovedDays === null
              ? '—'
              : comparison.shortfallMovedDays === Number.POSITIVE_INFINITY
                ? 'New shortfall'
                : comparison.shortfallMovedDays === Number.NEGATIVE_INFINITY
                  ? 'Cleared'
                  : `${comparison.shortfallMovedDays > 0 ? '−' : '+'}${Math.abs(comparison.shortfallMovedDays)} days`}
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">
            {comparison.scenarioBreachDate
              ? `crosses the buffer ${formatDay(comparison.scenarioBreachDate)}`
              : 'stays above your buffer'}
          </p>
        </div>
      </div>

      {/* chart */}
      <div className="rounded-2xl border border-stroke bg-white p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Baseline vs. with scenarios</h2>
          <p className="text-xs text-ink-muted">Gray = baseline · teal = with enabled scenarios · dashed = buffer</p>
        </div>
        <ForecastChart data={chartData} bufferCents={bufferCents} />
      </div>

      {/* AI parse */}
      <div className="rounded-2xl border border-stroke bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={nlInput}
            onChange={(e) => setNlInput(e.target.value)}
            placeholder='Describe a what-if: "Hire 2 employees at $6k/mo each starting September, and Customer X pays 30 days late"'
            className="flex-1"
          />
          <Button variant="secondary" onClick={parseWithAi} disabled={busy || !nlInput.trim()}>
            <Sparkles className="h-4 w-4" /> Parse
          </Button>
        </div>
      </div>

      {/* scenario list */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {scenarios.map((s) => (
          <motion.div
            key={s.id}
            layout
            className={cn(
              'rounded-2xl border bg-white p-6 transition-colors',
              enabled[s.id] ? 'border-brand' : 'border-stroke',
            )}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{s.name}</p>
                {s.description && <p className="mt-1 text-sm text-ink-muted">{s.description}</p>}
              </div>
              <div className="flex items-center gap-2">
                <ScenarioToggle
                  id={s.id}
                  enabled={enabled[s.id]}
                  onLocalChange={(v) => setEnabled((e) => ({ ...e, [s.id]: v }))}
                />
                <button
                  onClick={() => deleteScenario(s.id)}
                  className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger"
                  aria-label={`Delete ${s.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <ul className="mt-4 space-y-2 border-t border-stroke pt-4">
              {s.items.map((it) => (
                <li key={it.id} className="flex items-center justify-between gap-3 text-sm">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge variant="neutral">{ITEM_TYPE_LABELS[it.itemType]}</Badge>
                    <span className="truncate text-ink-muted">{it.name}</span>
                  </div>
                  <span className="money shrink-0 font-medium">
                    {it.itemType === 'delayed_receivable'
                      ? `+${it.shiftDays} days`
                      : it.itemType === 'cost_cut' && it.params.percent
                        ? `−${it.params.percent}%`
                        : it.amountCents != null
                          ? formatCents(it.amountCents, { showCents: false })
                          : ''}
                  </span>
                </li>
              ))}
            </ul>
          </motion.div>
        ))}

        {/* builder */}
        <div className="rounded-2xl border border-dashed border-stroke bg-white p-6">
          {!building ? (
            <button
              onClick={() => setBuilding(true)}
              className="flex h-full min-h-24 w-full flex-col items-center justify-center gap-2 text-ink-muted transition-colors hover:text-ink"
            >
              <Plus className="h-6 w-6" />
              <span className="text-sm font-medium">New scenario</span>
            </button>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="sc-name">Scenario name</Label>
                <Input
                  id="sc-name"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Hire 2 baristas in Q3"
                />
              </div>

              {draftItems.map((d, i) => (
                <div key={i} className="space-y-3 rounded-xl bg-offwhite p-4">
                  <div className="flex items-center justify-between">
                    <select
                      value={d.itemType}
                      onChange={(e) =>
                        setDraftItems((items) =>
                          items.map((x, j) => (j === i ? { ...x, itemType: e.target.value as ScenarioItemType } : x)),
                        )
                      }
                      className="h-9 rounded-xl border border-stroke bg-white px-2 text-sm"
                      aria-label="Item type"
                    >
                      {Object.entries(ITEM_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    {draftItems.length > 1 && (
                      <button
                        onClick={() => setDraftItems((items) => items.filter((_, j) => j !== i))}
                        className="text-xs text-ink-muted hover:text-danger"
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  {d.itemType === 'delayed_receivable' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <select
                        value={d.invoiceId}
                        onChange={(e) =>
                          setDraftItems((items) => items.map((x, j) => (j === i ? { ...x, invoiceId: e.target.value } : x)))
                        }
                        className="col-span-2 h-9 rounded-xl border border-stroke bg-white px-2 text-sm"
                        aria-label="Invoice"
                      >
                        <option value="">Pick an open invoice…</option>
                        {invoices.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.label}
                          </option>
                        ))}
                      </select>
                      <Input
                        type="number"
                        value={d.shiftDays}
                        onChange={(e) =>
                          setDraftItems((items) => items.map((x, j) => (j === i ? { ...x, shiftDays: e.target.value } : x)))
                        }
                        aria-label="Days late"
                        placeholder="Days late"
                      />
                    </div>
                  ) : d.itemType === 'cost_cut' ? (
                    <Input
                      type="number"
                      value={d.percent}
                      onChange={(e) =>
                        setDraftItems((items) => items.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))
                      }
                      aria-label="Percent cut"
                      placeholder="% cut on recurring vendor spend"
                    />
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <Input
                        type="number"
                        value={d.amountDollars}
                        onChange={(e) =>
                          setDraftItems((items) => items.map((x, j) => (j === i ? { ...x, amountDollars: e.target.value } : x)))
                        }
                        aria-label="Amount USD"
                        placeholder={d.itemType === 'new_hire' ? 'Monthly cost ($)' : 'Amount ($)'}
                      />
                      <Input
                        type="date"
                        value={d.startDate}
                        onChange={(e) =>
                          setDraftItems((items) => items.map((x, j) => (j === i ? { ...x, startDate: e.target.value } : x)))
                        }
                        aria-label="Start date"
                      />
                      {d.itemType === 'new_expense' && (
                        <select
                          value={d.recurrence}
                          onChange={(e) =>
                            setDraftItems((items) =>
                              items.map((x, j) => (j === i ? { ...x, recurrence: e.target.value as DraftItem['recurrence'] } : x)),
                            )
                          }
                          className="h-10 rounded-xl border border-stroke bg-white px-2 text-sm"
                          aria-label="Recurrence"
                        >
                          <option value="monthly">Monthly</option>
                          <option value="biweekly">Every 2 weeks</option>
                          <option value="weekly">Weekly</option>
                          <option value="none">One-time</option>
                        </select>
                      )}
                      {d.itemType === 'financing_draw' && (
                        <>
                          <Input
                            type="number"
                            value={d.termMonths}
                            onChange={(e) =>
                              setDraftItems((items) => items.map((x, j) => (j === i ? { ...x, termMonths: e.target.value } : x)))
                            }
                            aria-label="Term months"
                            placeholder="Term (months)"
                          />
                          <Input
                            type="number"
                            value={d.aprPercent}
                            onChange={(e) =>
                              setDraftItems((items) => items.map((x, j) => (j === i ? { ...x, aprPercent: e.target.value } : x)))
                            }
                            aria-label="APR percent"
                            placeholder="APR %"
                          />
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}

              <div className="flex items-center justify-between">
                <button
                  onClick={() => setDraftItems((items) => [...items, { ...EMPTY_DRAFT }])}
                  className="text-xs font-medium text-ink-muted hover:text-ink"
                >
                  + Add another item
                </button>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setBuilding(false)}>
                    Cancel
                  </Button>
                  <Button variant="brand" size="sm" onClick={saveScenario} disabled={busy}>
                    {busy ? 'Saving…' : 'Save & enable'}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
