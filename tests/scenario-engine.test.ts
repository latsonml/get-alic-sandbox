import { describe, expect, it } from 'vitest';
import { addDays, type ForecastEvent } from '../supabase/functions/_shared/forecast-engine.ts';
import {
  applyScenarioItems,
  compareScenarios,
  monthlyRepaymentCents,
  type ScenarioItem,
} from '../supabase/functions/_shared/scenario-engine.ts';

const TODAY = '2026-07-06';

function item(overrides: Partial<ScenarioItem>): ScenarioItem {
  return {
    id: 's1',
    itemType: 'one_time_expense',
    name: 'Item',
    amountCents: null,
    startDate: null,
    endDate: null,
    shiftDays: null,
    recurrence: 'none',
    invoiceId: null,
    params: {},
    ...overrides,
  };
}

const INVOICE_EVENT: ForecastEvent = {
  date: addDays(TODAY, 10),
  amountCents: 45_000_00,
  source: 'invoice',
  sourceId: 'inv-1',
  description: 'Invoice — Customer X',
};

describe('delayed_receivable', () => {
  it('shifts the linked invoice event by shift_days', () => {
    const out = applyScenarioItems(
      [INVOICE_EVENT],
      [item({ itemType: 'delayed_receivable', invoiceId: 'inv-1', shiftDays: 30 })],
      TODAY,
      90,
    );
    expect(out).toHaveLength(1);
    expect(out[0].date).toBe(addDays(TODAY, 40));
    expect(out[0].amountCents).toBe(45_000_00);
  });

  it('drops the event when the delay pushes it past the horizon', () => {
    const out = applyScenarioItems(
      [INVOICE_EVENT],
      [item({ itemType: 'delayed_receivable', invoiceId: 'inv-1', shiftDays: 85 })],
      TODAY,
      90,
    );
    expect(out).toHaveLength(0);
  });

  it('leaves unrelated invoices untouched', () => {
    const other: ForecastEvent = { ...INVOICE_EVENT, sourceId: 'inv-2', description: 'Invoice — Other' };
    const out = applyScenarioItems(
      [INVOICE_EVENT, other],
      [item({ itemType: 'delayed_receivable', invoiceId: 'inv-1', shiftDays: 10 })],
      TODAY,
      90,
    );
    expect(out.find((e) => e.sourceId === 'inv-2')?.date).toBe(INVOICE_EVENT.date);
    expect(out.find((e) => e.sourceId === 'inv-1')?.date).toBe(addDays(TODAY, 20));
  });
});

describe('one-time and recurring items', () => {
  it('one_time_expense is negative, one_time_income positive', () => {
    const out = applyScenarioItems(
      [],
      [
        item({ id: 'a', itemType: 'one_time_expense', amountCents: 10_000_00, startDate: addDays(TODAY, 5) }),
        item({ id: 'b', itemType: 'one_time_income', amountCents: 4_000_00, startDate: addDays(TODAY, 6) }),
      ],
      TODAY,
      90,
    );
    expect(out.map((e) => e.amountCents)).toEqual([-10_000_00, 4_000_00]);
  });

  it('new_hire recurs monthly from start date (2 hires @ $14,200/mo pattern)', () => {
    const out = applyScenarioItems(
      [],
      [item({ itemType: 'new_hire', amountCents: 28_400_00, startDate: addDays(TODAY, 20) })],
      TODAY,
      90,
    );
    expect(out.length).toBe(3); // day 20, ~50, ~81
    expect(out.every((e) => e.amountCents === -28_400_00)).toBe(true);
  });

  it('cost_cut percent scales recurring outflows only', () => {
    const events: ForecastEvent[] = [
      { date: addDays(TODAY, 7), amountCents: -10_000_00, source: 'recurring', sourceId: null, description: 'Vendor spend' },
      { date: addDays(TODAY, 8), amountCents: -5_000_00, source: 'payroll', sourceId: null, description: 'Payroll' },
      { date: addDays(TODAY, 9), amountCents: 3_000_00, source: 'invoice', sourceId: null, description: 'Invoice' },
    ];
    const out = applyScenarioItems(
      events,
      [item({ itemType: 'cost_cut', params: { percent: 20 } })],
      TODAY,
      90,
    );
    expect(out.find((e) => e.description.includes('Vendor'))?.amountCents).toBe(-8_000_00);
    expect(out.find((e) => e.description === 'Payroll')?.amountCents).toBe(-5_000_00);
    expect(out.find((e) => e.description === 'Invoice')?.amountCents).toBe(3_000_00);
  });
});

describe('financing_draw', () => {
  it('adds the draw inflow plus amortized monthly repayments', () => {
    const out = applyScenarioItems(
      [],
      [
        item({
          itemType: 'financing_draw',
          amountCents: 50_000_00,
          startDate: addDays(TODAY, 10),
          params: { termMonths: 12, aprPercent: 12 },
        }),
      ],
      TODAY,
      90,
    );
    const draw = out.find((e) => e.description.includes('draw'));
    expect(draw?.amountCents).toBe(50_000_00);
    const repayments = out.filter((e) => e.description.includes('repayment'));
    expect(repayments.length).toBe(2); // two monthly payments inside 90 days
    const expected = monthlyRepaymentCents(50_000_00, 12, 12);
    expect(repayments.every((e) => e.amountCents === -expected)).toBe(true);
  });

  it('monthlyRepaymentCents: known amortization values', () => {
    // $50k @ 12% APR × 12mo ≈ $4,442.44/mo
    expect(monthlyRepaymentCents(50_000_00, 12, 12)).toBe(444244);
    // zero interest divides evenly
    expect(monthlyRepaymentCents(12_000_00, 0, 12)).toBe(100_000);
  });
});

describe('compareScenarios — deltas and shortfall movement', () => {
  const BUFFER = 25_000_00;

  it('a delayed receivable lowers the trough and moves the shortfall closer', () => {
    const baseline: ForecastEvent[] = [
      INVOICE_EVENT, // +45k day 10
      { date: addDays(TODAY, 15), amountCents: -60_000_00, source: 'bill', sourceId: null, description: 'Big bill' },
    ];
    const cmp = compareScenarios(
      40_000_00,
      baseline,
      [item({ itemType: 'delayed_receivable', invoiceId: 'inv-1', shiftDays: 30 })],
      TODAY,
      90,
      BUFFER,
    );
    // baseline: 40k → 85k (day10) → 25k (day15): lowest 25k, no breach (not < buffer)
    expect(cmp.baselineLowest.projectedBalanceCents).toBe(25_000_00);
    expect(cmp.baselineBreachDate).toBeNull();
    // scenario: 40k → -20k on day 15 → +25k on day 40: lowest -20k, breach day 15
    expect(cmp.scenarioLowest.projectedBalanceCents).toBe(-20_000_00);
    expect(cmp.deltaLowestCents).toBe(-45_000_00);
    expect(cmp.scenarioBreachDate).toBe(addDays(TODAY, 15));
    expect(cmp.shortfallMovedDays).toBe(Number.POSITIVE_INFINITY); // created a shortfall
  });

  it('a financing draw can erase a shortfall (−∞ marker)', () => {
    const baseline: ForecastEvent[] = [
      { date: addDays(TODAY, 15), amountCents: -30_000_00, source: 'bill', sourceId: null, description: 'Bill' },
    ];
    const cmp = compareScenarios(
      40_000_00,
      baseline,
      [
        item({
          itemType: 'financing_draw',
          amountCents: 50_000_00,
          startDate: addDays(TODAY, 5),
          params: { termMonths: 24, aprPercent: 10 },
        }),
      ],
      TODAY,
      90,
      BUFFER,
    );
    expect(cmp.baselineBreachDate).toBe(addDays(TODAY, 15));
    expect(cmp.scenarioBreachDate).toBeNull();
    expect(cmp.shortfallMovedDays).toBe(Number.NEGATIVE_INFINITY);
  });

  it('baseline is never mutated by scenario application', () => {
    const baseline: ForecastEvent[] = [{ ...INVOICE_EVENT }];
    const frozen = JSON.stringify(baseline);
    applyScenarioItems(baseline, [item({ itemType: 'delayed_receivable', invoiceId: 'inv-1', shiftDays: 10 })], TODAY, 90);
    expect(JSON.stringify(baseline)).toBe(frozen);
  });
});
