import { describe, expect, it } from 'vitest';
import {
  previousMonthPeriod,
  prorateRevenue,
  reconcile,
  type MonthlyRevenue,
} from '../supabase/functions/_shared/reconciliation-engine.ts';

const JUNE: MonthlyRevenue = { month: '2026-06-01', revenueCents: 9_000_000 }; // $90,000
const JULY: MonthlyRevenue = { month: '2026-07-01', revenueCents: 6_200_000 }; // $62,000

describe('prorateRevenue', () => {
  it('full month passes through exactly', () => {
    const { revenueCents, months } = prorateRevenue([JUNE], '2026-06-01', '2026-06-30');
    expect(revenueCents).toBe(9_000_000);
    expect(months[0].proration).toBe('full month');
    expect(months[0].overlapDays).toBe(30);
  });

  it('partial month prorates by calendar days (15 of 30)', () => {
    const { revenueCents, months } = prorateRevenue([JUNE], '2026-06-16', '2026-06-30');
    expect(revenueCents).toBe(4_500_000); // exactly half
    expect(months[0].proration).toBe('partial month');
    expect(months[0].overlapDays).toBe(15);
  });

  it('spans multiple months, prorating only the partial edges', () => {
    const { revenueCents, months } = prorateRevenue([JUNE, JULY], '2026-06-16', '2026-07-31');
    expect(months).toHaveLength(2);
    expect(revenueCents).toBe(4_500_000 + 6_200_000);
    expect(months[1].proration).toBe('full month');
  });

  it('31-day month prorates on 31 days', () => {
    const { revenueCents } = prorateRevenue([JULY], '2026-07-01', '2026-07-10');
    expect(revenueCents).toBe(Math.round((6_200_000 * 10) / 31));
  });

  it('months outside the period contribute nothing', () => {
    const { revenueCents, months } = prorateRevenue([JUNE, JULY], '2026-07-01', '2026-07-31');
    expect(revenueCents).toBe(6_200_000);
    expect(months).toHaveLength(1);
  });
});

describe('reconcile — the funder-facing math', () => {
  const base = {
    periodStart: '2026-06-01',
    periodEnd: '2026-06-30',
    fundedDate: '2025-12-08',
    specifiedPercentage: 0.12,
    monthlyRevenue: [JUNE],
  };

  it('calculated = revenue × specified %, variance = paid − calculated', () => {
    const r = reconcile({
      ...base,
      payments: [
        { date: '2026-06-01', amountCents: 287_500 },
        { date: '2026-06-08', amountCents: 287_500 },
        { date: '2026-06-15', amountCents: 287_500 },
        { date: '2026-06-22', amountCents: 287_500 },
        { date: '2026-06-29', amountCents: 287_500 },
      ],
    });
    expect(r.revenueCents).toBe(9_000_000);
    expect(r.calculatedOwedCents).toBe(1_080_000); // $10,800
    expect(r.actualPaidCents).toBe(1_437_500); // $14,375
    expect(r.varianceCents).toBe(357_500); // overpaid $3,575
  });

  it('underpayment yields a negative variance (no refund due)', () => {
    const r = reconcile({
      ...base,
      payments: [{ date: '2026-06-15', amountCents: 500_000 }],
    });
    expect(r.varianceCents).toBe(500_000 - 1_080_000);
    expect(r.varianceCents).toBeLessThan(0);
  });

  it('partial FIRST month: period start clamps to the funded date', () => {
    const r = reconcile({
      ...base,
      fundedDate: '2026-06-16',
      payments: [
        { date: '2026-06-10', amountCents: 287_500 }, // before funding — excluded
        { date: '2026-06-22', amountCents: 287_500 },
      ],
    });
    expect(r.periodStart).toBe('2026-06-16');
    expect(r.revenueCents).toBe(4_500_000); // half of June
    expect(r.calculatedOwedCents).toBe(540_000);
    expect(r.actualPaidCents).toBe(287_500);
  });

  it('refunds received in the period net against payments', () => {
    const r = reconcile({
      ...base,
      payments: [
        { date: '2026-06-08', amountCents: 287_500 },
        { date: '2026-06-20', amountCents: -100_000 }, // funder refund
      ],
    });
    expect(r.actualPaidCents).toBe(187_500);
  });

  it('payments outside the period are excluded', () => {
    const r = reconcile({
      ...base,
      payments: [
        { date: '2026-05-31', amountCents: 287_500 },
        { date: '2026-07-01', amountCents: 287_500 },
        { date: '2026-06-15', amountCents: 287_500 },
      ],
    });
    expect(r.actualPaidCents).toBe(287_500);
  });

  it('methodology documents each month with proration detail', () => {
    const r = reconcile({
      ...base,
      fundedDate: '2026-06-16',
      payments: [],
    });
    expect(r.methodology.source).toBe('heron_summaries');
    expect(r.methodology.specifiedPercentage).toBe(0.12);
    expect(r.methodology.months).toEqual([
      {
        month: '2026-06',
        monthRevenueCents: 9_000_000,
        daysInMonth: 30,
        overlapDays: 15,
        proratedRevenueCents: 4_500_000,
        proration: 'partial month',
      },
    ]);
  });

  it('is deterministic and side-effect free', () => {
    const args = { ...base, payments: [{ date: '2026-06-15', amountCents: 100 }] };
    expect(reconcile(args)).toEqual(reconcile(args));
  });
});

describe('previousMonthPeriod', () => {
  it('covers the prior full calendar month', () => {
    expect(previousMonthPeriod('2026-07-01')).toEqual({ start: '2026-06-01', end: '2026-06-30' });
    expect(previousMonthPeriod('2026-01-15')).toEqual({ start: '2025-12-01', end: '2025-12-31' });
    expect(previousMonthPeriod('2026-03-01')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });
});
