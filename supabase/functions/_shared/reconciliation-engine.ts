/**
 * MCA reconciliation engine — the flagship money math. These numbers go into
 * refund-request emails to funders, so every step is deterministic,
 * integer-cents, and fully documented in the returned methodology.
 *
 * Revenue authority: Heron-derived monthly summaries, prorated by calendar
 * days for partial months (e.g. a position funded mid-month, or a custom
 * period). calculated = revenue × specified%; variance = actual − calculated.
 */

export interface MonthlyRevenue {
  month: string; // first of month, yyyy-mm-01
  revenueCents: number;
}

export interface FunderPayment {
  date: string;
  amountCents: number; // positive = debit to funder; negative = refund received
}

export interface MonthMethodology {
  month: string; // yyyy-mm
  monthRevenueCents: number;
  daysInMonth: number;
  overlapDays: number;
  proratedRevenueCents: number;
  proration: 'full month' | 'partial month';
}

export interface ReconciliationResult {
  periodStart: string;
  periodEnd: string;
  revenueCents: number;
  calculatedOwedCents: number;
  actualPaidCents: number;
  varianceCents: number; // positive = merchant overpaid
  methodology: {
    source: 'heron_summaries';
    specifiedPercentage: number;
    months: MonthMethodology[];
  };
}

function daysInMonthOf(monthIso: string): number {
  const d = new Date(`${monthIso.slice(0, 7)}-01T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

function monthEnd(monthIso: string): string {
  const d = new Date(`${monthIso.slice(0, 7)}-01T00:00:00Z`);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return last.toISOString().slice(0, 10);
}

function overlapDaysInclusive(aStart: string, aEnd: string, bStart: string, bEnd: string): number {
  const start = aStart > bStart ? aStart : bStart;
  const end = aEnd < bEnd ? aEnd : bEnd;
  if (start > end) return 0;
  return (
    Math.round(
      (new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime()) /
        86_400_000,
    ) + 1
  );
}

/**
 * Prorate Heron monthly revenue over an arbitrary period (inclusive dates).
 * Full months pass through exactly; partial months scale by calendar-day
 * overlap. Rounding: each month rounds independently (documented per month).
 */
export function prorateRevenue(
  monthly: MonthlyRevenue[],
  periodStart: string,
  periodEnd: string,
): { revenueCents: number; months: MonthMethodology[] } {
  const months: MonthMethodology[] = [];
  let total = 0;

  for (const m of monthly) {
    const mStart = `${m.month.slice(0, 7)}-01`;
    const mEnd = monthEnd(m.month);
    const overlap = overlapDaysInclusive(mStart, mEnd, periodStart, periodEnd);
    if (overlap === 0) continue;
    const dim = daysInMonthOf(m.month);
    const prorated =
      overlap === dim ? m.revenueCents : Math.round((m.revenueCents * overlap) / dim);
    total += prorated;
    months.push({
      month: m.month.slice(0, 7),
      monthRevenueCents: m.revenueCents,
      daysInMonth: dim,
      overlapDays: overlap,
      proratedRevenueCents: prorated,
      proration: overlap === dim ? 'full month' : 'partial month',
    });
  }

  return { revenueCents: total, months: months.sort((a, b) => a.month.localeCompare(b.month)) };
}

export function reconcile(args: {
  periodStart: string;
  periodEnd: string;
  /** effective period start is clamped to the funded date */
  fundedDate: string;
  specifiedPercentage: number; // fraction, e.g. 0.12
  monthlyRevenue: MonthlyRevenue[];
  payments: FunderPayment[];
}): ReconciliationResult {
  const effectiveStart =
    args.fundedDate > args.periodStart ? args.fundedDate : args.periodStart;

  const { revenueCents, months } = prorateRevenue(
    args.monthlyRevenue,
    effectiveStart,
    args.periodEnd,
  );

  const calculatedOwedCents = Math.round(revenueCents * args.specifiedPercentage);

  const actualPaidCents = args.payments
    .filter((p) => p.date >= effectiveStart && p.date <= args.periodEnd)
    .reduce((s, p) => s + p.amountCents, 0);

  return {
    periodStart: effectiveStart,
    periodEnd: args.periodEnd,
    revenueCents,
    calculatedOwedCents,
    actualPaidCents,
    varianceCents: actualPaidCents - calculatedOwedCents,
    methodology: {
      source: 'heron_summaries',
      specifiedPercentage: args.specifiedPercentage,
      months,
    },
  };
}

/** Previous full calendar month for a given date. */
export function previousMonthPeriod(todayIso: string): { start: string; end: string } {
  const d = new Date(`${todayIso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  const start = d.toISOString().slice(0, 10);
  return { start, end: monthEnd(start) };
}
