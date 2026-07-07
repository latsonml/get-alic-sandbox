/**
 * Forecast engine — pure, deterministic, explainable.
 *
 * Layers onto current live balances: open invoices (due date shifted by the
 * customer's historical average days-late), open bills (planned payment date
 * wins), recurring transactions detected from history, and manual items.
 * Produces the sparse cash events (the explanation) and the daily projected
 * balance series (the chart).
 *
 * Zero imports; runs in Node, Deno, Vitest, and the browser (scenario
 * recompute reuses it client-side in Phase 7). All money integer cents.
 */

// ── date helpers (UTC-safe, ISO yyyy-mm-dd in/out) ───────────────────────────

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function addMonthsClamped(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000,
  );
}

// ── types ────────────────────────────────────────────────────────────────────

export type EventSource = 'invoice' | 'bill' | 'recurring' | 'payroll' | 'manual';

export interface EngineInvoice {
  id: string;
  customerRef: string | null;
  customerName: string;
  dueDate: string;
  balanceCents: number; // positive
}

export interface EngineBill {
  id: string;
  vendorName: string;
  dueDate: string | null;
  plannedPaymentDate: string | null;
  balanceCents: number; // positive
}

export type Cadence = { type: 'days'; days: number } | { type: 'monthly' };

export interface RecurringItem {
  key: string;
  description: string;
  amountCents: number; // signed
  cadence: Cadence;
  nextDate: string;
  isPayroll?: boolean;
}

export interface ManualItem {
  id: string;
  name: string;
  amountCents: number; // signed
  itemDate: string;
  recurrence: 'none' | 'weekly' | 'biweekly' | 'monthly';
  endDate: string | null;
}

export interface ForecastInput {
  today: string;
  horizonDays: number;
  baseBalanceCents: number;
  invoices: EngineInvoice[];
  /** avg days-late per customerRef, from paid-invoice history */
  customerLateness: Record<string, number>;
  bills: EngineBill[];
  recurring: RecurringItem[];
  manual: ManualItem[];
}

export interface ForecastEvent {
  date: string;
  amountCents: number; // signed
  source: EventSource;
  sourceId: string | null;
  description: string;
}

export interface ForecastDay {
  date: string;
  netCents: number;
  projectedBalanceCents: number;
}

export interface ForecastResult {
  events: ForecastEvent[];
  days: ForecastDay[];
  lowest: ForecastDay;
}

// ── invoice timing ───────────────────────────────────────────────────────────

/** Clamp for pathological payer history. */
const MAX_AVG_DAYS_LATE = 60;
const MIN_AVG_DAYS_LATE = -10;
/** An already-overdue invoice is assumed to land no sooner than 3 days out. */
const OVERDUE_GRACE_DAYS = 3;

export function avgDaysLate(history: { dueDate: string; paidDate: string }[]): number {
  if (!history.length) return 0;
  const total = history.reduce((s, h) => s + daysBetween(h.dueDate, h.paidDate), 0);
  const avg = total / history.length;
  return Math.max(MIN_AVG_DAYS_LATE, Math.min(MAX_AVG_DAYS_LATE, avg));
}

export function expectedInvoiceDate(
  invoice: EngineInvoice,
  lateness: Record<string, number>,
  today: string,
): string {
  const late = Math.round(lateness[invoice.customerRef ?? ''] ?? 0);
  const shifted = addDays(invoice.dueDate, late);
  const floor = addDays(today, OVERDUE_GRACE_DAYS);
  return shifted > floor ? shifted : floor;
}

// ── recurring detection from transaction history ────────────────────────────

export interface HistoryTxn {
  date: string;
  amountCents: number;
  merchant: string | null;
  category: string | null;
  recurringGroup: string | null;
}

const PAYROLL_CATEGORIES = new Set(['payroll']);
const EXCLUDED_CATEGORIES = new Set(['transfer']);
const MIN_OCCURRENCES = 3;
const AMOUNT_TOLERANCE = 0.4; // every amount within ±40% of the median

function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function detectRecurring(txns: HistoryTxn[], today: string): RecurringItem[] {
  const groups = new Map<string, HistoryTxn[]>();
  for (const t of txns) {
    if (t.category && EXCLUDED_CATEGORIES.has(t.category)) continue;
    const key =
      t.recurringGroup ??
      `${t.category ?? 'uncat'}:${(t.merchant ?? '').toLowerCase()}:${t.amountCents > 0 ? 'in' : 'out'}`;
    if (!t.merchant && !t.recurringGroup) continue;
    const g = groups.get(key);
    if (g) g.push(t);
    else groups.set(key, [t]);
  }

  const items: RecurringItem[] = [];
  for (const [key, g] of groups) {
    if (g.length < MIN_OCCURRENCES) continue;
    const sorted = g.slice().sort((a, b) => a.date.localeCompare(b.date));
    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      intervals.push(daysBetween(sorted[i - 1].date, sorted[i].date));
    }
    const m = median(intervals);

    let cadence: Cadence | null = null;
    if (m >= 6 && m <= 8) cadence = { type: 'days', days: 7 };
    else if (m >= 13 && m <= 15) cadence = { type: 'days', days: 14 };
    else if (m >= 27 && m <= 32) cadence = { type: 'monthly' };
    if (!cadence) continue;

    const amounts = sorted.map((t) => t.amountCents);
    const medAmount = median(amounts);
    if (medAmount === 0) continue;
    const consistent = amounts.every(
      (a) => Math.abs(a - medAmount) <= Math.abs(medAmount) * AMOUNT_TOLERANCE,
    );
    if (!consistent) continue;

    // stale groups (stopped subscriptions, paid-off debits) don't project
    const last = sorted[sorted.length - 1];
    const cadenceDays = cadence.type === 'days' ? cadence.days : 31;
    if (daysBetween(last.date, today) > cadenceDays * 2) continue;

    let nextDate =
      cadence.type === 'days' ? addDays(last.date, cadence.days) : addMonthsClamped(last.date, 1);
    while (nextDate <= today) {
      nextDate =
        cadence.type === 'days' ? addDays(nextDate, cadence.days) : addMonthsClamped(nextDate, 1);
    }

    items.push({
      key,
      description: last.merchant ?? key,
      amountCents: Math.round(medAmount),
      cadence,
      nextDate,
      isPayroll: Boolean(last.category && PAYROLL_CATEGORIES.has(last.category)),
    });
  }
  return items.sort((a, b) => a.key.localeCompare(b.key));
}

// ── event expansion ──────────────────────────────────────────────────────────

function expandCadence(
  start: string,
  cadence: Cadence,
  from: string,
  to: string,
  endDate?: string | null,
): string[] {
  const out: string[] = [];
  let d = start;
  let guard = 0;
  while (d <= to && guard++ < 1000) {
    if (d > from && (!endDate || d <= endDate)) out.push(d);
    d = cadence.type === 'days' ? addDays(d, cadence.days) : addMonthsClamped(d, 1);
  }
  return out;
}

export function expandEvents(input: ForecastInput): ForecastEvent[] {
  const { today, horizonDays } = input;
  const end = addDays(today, horizonDays);
  const events: ForecastEvent[] = [];

  for (const inv of input.invoices) {
    const date = expectedInvoiceDate(inv, input.customerLateness, today);
    if (date > today && date <= end) {
      events.push({
        date,
        amountCents: inv.balanceCents,
        source: 'invoice',
        sourceId: inv.id,
        description: `Invoice — ${inv.customerName}`,
      });
    }
  }

  for (const bill of input.bills) {
    const raw = bill.plannedPaymentDate ?? bill.dueDate;
    if (!raw) continue;
    const floor = addDays(today, 1);
    const date = raw > floor ? raw : floor;
    if (date <= end) {
      events.push({
        date,
        amountCents: -bill.balanceCents,
        source: 'bill',
        sourceId: bill.id,
        description: `Bill — ${bill.vendorName}`,
      });
    }
  }

  for (const r of input.recurring) {
    for (const date of expandCadence(r.nextDate, r.cadence, today, end)) {
      events.push({
        date,
        amountCents: r.amountCents,
        source: r.isPayroll ? 'payroll' : 'recurring',
        sourceId: null,
        description: r.description,
      });
    }
  }

  for (const m of input.manual) {
    if (m.recurrence === 'none') {
      if (m.itemDate > today && m.itemDate <= end) {
        events.push({
          date: m.itemDate,
          amountCents: m.amountCents,
          source: 'manual',
          sourceId: m.id,
          description: m.name,
        });
      }
      continue;
    }
    const cadence: Cadence =
      m.recurrence === 'monthly'
        ? { type: 'monthly' }
        : { type: 'days', days: m.recurrence === 'weekly' ? 7 : 14 };
    // find the first occurrence after today
    let start = m.itemDate;
    let guard = 0;
    while (start <= today && guard++ < 1000) {
      start = cadence.type === 'days' ? addDays(start, cadence.days) : addMonthsClamped(start, 1);
    }
    for (const date of expandCadence(start, cadence, today, end, m.endDate)) {
      events.push({
        date,
        amountCents: m.amountCents,
        source: 'manual',
        sourceId: m.id,
        description: m.name,
      });
    }
  }

  return events.sort((a, b) => a.date.localeCompare(b.date));
}

// ── daily projection ─────────────────────────────────────────────────────────

export function projectDaily(
  baseBalanceCents: number,
  events: ForecastEvent[],
  today: string,
  horizonDays: number,
): ForecastDay[] {
  const byDate = new Map<string, number>();
  for (const e of events) {
    byDate.set(e.date, (byDate.get(e.date) ?? 0) + e.amountCents);
  }
  const days: ForecastDay[] = [];
  let balance = baseBalanceCents;
  for (let i = 1; i <= horizonDays; i++) {
    const date = addDays(today, i);
    const net = byDate.get(date) ?? 0;
    balance += net;
    days.push({ date, netCents: net, projectedBalanceCents: balance });
  }
  return days;
}

export function buildForecast(input: ForecastInput): ForecastResult {
  const events = expandEvents(input);
  const days = projectDaily(input.baseBalanceCents, events, input.today, input.horizonDays);
  const lowest = days.reduce(
    (min, d) => (d.projectedBalanceCents < min.projectedBalanceCents ? d : min),
    days[0] ?? {
      date: input.today,
      netCents: 0,
      projectedBalanceCents: input.baseBalanceCents,
    },
  );
  return { events, days, lowest };
}

export function firstBreach(days: ForecastDay[], bufferCents: number): ForecastDay | null {
  return days.find((d) => d.projectedBalanceCents < bufferCents) ?? null;
}
