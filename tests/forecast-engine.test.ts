import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsClamped,
  avgDaysLate,
  buildForecast,
  daysBetween,
  detectRecurring,
  expandEvents,
  expectedInvoiceDate,
  firstBreach,
  projectDaily,
  type EngineInvoice,
  type ForecastInput,
  type HistoryTxn,
} from '../supabase/functions/_shared/forecast-engine.ts';

const TODAY = '2026-07-06';

function baseInput(overrides: Partial<ForecastInput> = {}): ForecastInput {
  return {
    today: TODAY,
    horizonDays: 90,
    baseBalanceCents: 100_000_00,
    invoices: [],
    customerLateness: {},
    bills: [],
    recurring: [],
    manual: [],
    ...overrides,
  };
}

describe('date helpers', () => {
  it('addDays crosses month/year boundaries', () => {
    expect(addDays('2026-07-30', 3)).toBe('2026-08-02');
    expect(addDays('2026-12-30', 5)).toBe('2027-01-04');
    expect(addDays('2026-07-06', -6)).toBe('2026-06-30');
  });

  it('addMonthsClamped clamps Jan 31 → Feb 28', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-03-15', 1)).toBe('2026-04-15');
  });

  it('daysBetween is signed', () => {
    expect(daysBetween('2026-07-01', '2026-07-06')).toBe(5);
    expect(daysBetween('2026-07-06', '2026-07-01')).toBe(-5);
  });
});

describe('avgDaysLate', () => {
  it('averages paid-vs-due gaps', () => {
    expect(
      avgDaysLate([
        { dueDate: '2026-06-01', paidDate: '2026-06-11' }, // +10
        { dueDate: '2026-06-15', paidDate: '2026-06-19' }, // +4
      ]),
    ).toBe(7);
  });

  it('clamps chronic late payers to 60 and early payers to −10', () => {
    expect(avgDaysLate([{ dueDate: '2026-01-01', paidDate: '2026-06-01' }])).toBe(60);
    expect(avgDaysLate([{ dueDate: '2026-06-01', paidDate: '2026-01-01' }])).toBe(-10);
  });

  it('empty history → 0', () => {
    expect(avgDaysLate([])).toBe(0);
  });
});

describe('expectedInvoiceDate — due-date shifting', () => {
  const inv: EngineInvoice = {
    id: 'i1',
    customerRef: 'cust-1',
    customerName: 'Acme',
    dueDate: '2026-07-20',
    balanceCents: 10_000_00,
  };

  it('shifts by the customer average lateness', () => {
    expect(expectedInvoiceDate(inv, { 'cust-1': 9 }, TODAY)).toBe('2026-07-29');
  });

  it('no history → due date as-is', () => {
    expect(expectedInvoiceDate(inv, {}, TODAY)).toBe('2026-07-20');
  });

  it('overdue invoices clamp to today + 3, never the past', () => {
    const overdue = { ...inv, dueDate: '2026-06-01' };
    expect(expectedInvoiceDate(overdue, {}, TODAY)).toBe(addDays(TODAY, 3));
    // even with lateness that lands in the past
    expect(expectedInvoiceDate(overdue, { 'cust-1': 10 }, TODAY)).toBe(addDays(TODAY, 3));
  });

  it('early payers pull the date forward but not before today+3', () => {
    const nearDue = { ...inv, dueDate: addDays(TODAY, 4) };
    expect(expectedInvoiceDate(nearDue, { 'cust-1': -10 }, TODAY)).toBe(addDays(TODAY, 3));
  });
});

describe('detectRecurring', () => {
  function series(dates: string[], amount: number, merchant = 'Gusto', category = 'payroll'): HistoryTxn[] {
    return dates.map((date) => ({
      date,
      amountCents: amount,
      merchant,
      category,
      recurringGroup: null,
    }));
  }

  it('detects biweekly payroll and projects the next date', () => {
    const items = detectRecurring(
      series(['2026-05-25', '2026-06-08', '2026-06-22', '2026-07-06'], -14_200_00),
      TODAY,
    );
    expect(items).toHaveLength(1);
    expect(items[0].cadence).toEqual({ type: 'days', days: 14 });
    expect(items[0].amountCents).toBe(-14_200_00);
    expect(items[0].nextDate).toBe('2026-07-20');
    expect(items[0].isPayroll).toBe(true);
  });

  it('detects monthly rent (28–31 day gaps)', () => {
    const items = detectRecurring(
      series(['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01'], -6_500_00, 'Roast House', 'rent'),
      TODAY,
    );
    expect(items).toHaveLength(1);
    expect(items[0].cadence).toEqual({ type: 'monthly' });
    expect(items[0].nextDate).toBe('2026-08-01');
  });

  it('rejects irregular cadences', () => {
    const items = detectRecurring(
      series(['2026-05-01', '2026-05-04', '2026-06-20', '2026-07-01'], -5_000_00, 'Rando'),
      TODAY,
    );
    expect(items).toHaveLength(0);
  });

  it('rejects wildly varying amounts', () => {
    const txns = [
      ...series(['2026-06-08'], -1_000_00, 'Vendor', 'inventory'),
      ...series(['2026-06-15'], -9_000_00, 'Vendor', 'inventory'),
      ...series(['2026-06-22'], -2_000_00, 'Vendor', 'inventory'),
      ...series(['2026-06-29'], -8_000_00, 'Vendor', 'inventory'),
    ];
    expect(detectRecurring(txns, TODAY)).toHaveLength(0);
  });

  it('ignores transfers and stale groups', () => {
    const transfers = series(
      ['2026-06-15', '2026-06-22', '2026-06-29'],
      -5_000_00,
      'Savings Transfer',
      'transfer',
    );
    expect(detectRecurring(transfers, TODAY)).toHaveLength(0);

    const stale = series(['2026-01-05', '2026-01-12', '2026-01-19'], -300_00, 'Old SaaS', 'software');
    expect(detectRecurring(stale, TODAY)).toHaveLength(0);
  });

  it('requires at least 3 occurrences', () => {
    expect(
      detectRecurring(series(['2026-06-22', '2026-06-29'], -100_00, 'Newbie', 'software'), TODAY),
    ).toHaveLength(0);
  });
});

describe('expandEvents + projectDaily — balance projection', () => {
  it('single invoice: balance steps up on the expected date', () => {
    const input = baseInput({
      invoices: [
        { id: 'i1', customerRef: null, customerName: 'Acme', dueDate: addDays(TODAY, 10), balanceCents: 25_000_00 },
      ],
    });
    const { days } = buildForecast(input);
    const before = days.find((d) => d.date === addDays(TODAY, 9))!;
    const after = days.find((d) => d.date === addDays(TODAY, 10))!;
    expect(before.projectedBalanceCents).toBe(100_000_00);
    expect(after.projectedBalanceCents).toBe(125_000_00);
  });

  it('bill uses planned payment date over due date', () => {
    const input = baseInput({
      bills: [
        {
          id: 'b1',
          vendorName: 'Rent Co',
          dueDate: addDays(TODAY, 5),
          plannedPaymentDate: addDays(TODAY, 12),
          balanceCents: 8_000_00,
        },
      ],
    });
    const events = expandEvents(input);
    expect(events).toHaveLength(1);
    expect(events[0].date).toBe(addDays(TODAY, 12));
    expect(events[0].amountCents).toBe(-8_000_00);
  });

  it('overdue bill lands tomorrow, not the past', () => {
    const input = baseInput({
      bills: [
        { id: 'b1', vendorName: 'V', dueDate: addDays(TODAY, -10), plannedPaymentDate: null, balanceCents: 100_00 },
      ],
    });
    expect(expandEvents(input)[0].date).toBe(addDays(TODAY, 1));
  });

  it('weekly recurring repeats to the horizon and payroll is tagged', () => {
    const input = baseInput({
      horizonDays: 30,
      recurring: [
        {
          key: 'k',
          description: 'Gusto',
          amountCents: -14_200_00,
          cadence: { type: 'days', days: 14 },
          nextDate: addDays(TODAY, 7),
          isPayroll: true,
        },
      ],
    });
    const events = expandEvents(input);
    expect(events.map((e) => e.date)).toEqual([addDays(TODAY, 7), addDays(TODAY, 21)]);
    expect(events.every((e) => e.source === 'payroll')).toBe(true);
  });

  it('monthly manual item with end date stops on time', () => {
    const input = baseInput({
      horizonDays: 120,
      manual: [
        {
          id: 'm1',
          name: 'New hire salary',
          amountCents: -7_000_00,
          itemDate: addDays(TODAY, 10),
          recurrence: 'monthly',
          endDate: addDays(TODAY, 75),
        },
      ],
    });
    const events = expandEvents(input);
    expect(events.length).toBe(3); // day 10, ~40, ~71 — day ~101 is past endDate
    expect(events.every((e) => e.amountCents === -7_000_00)).toBe(true);
  });

  it('multiple events on one day aggregate into that day net', () => {
    const d = addDays(TODAY, 5);
    const days = projectDaily(
      10_000_00,
      [
        { date: d, amountCents: 5_000_00, source: 'invoice', sourceId: null, description: '' },
        { date: d, amountCents: -2_000_00, source: 'bill', sourceId: null, description: '' },
      ],
      TODAY,
      10,
    );
    const day = days.find((x) => x.date === d)!;
    expect(day.netCents).toBe(3_000_00);
    expect(day.projectedBalanceCents).toBe(13_000_00);
    expect(days[days.length - 1].projectedBalanceCents).toBe(13_000_00);
  });

  it('events outside the horizon are excluded', () => {
    const input = baseInput({
      horizonDays: 30,
      invoices: [
        { id: 'i1', customerRef: null, customerName: 'Late Co', dueDate: addDays(TODAY, 45), balanceCents: 1_00 },
      ],
    });
    expect(expandEvents(input)).toHaveLength(0);
  });

  it('lowest point and buffer breach are found', () => {
    const input = baseInput({
      baseBalanceCents: 30_000_00,
      horizonDays: 60,
      bills: [
        { id: 'b1', vendorName: 'Big bill', dueDate: addDays(TODAY, 10), plannedPaymentDate: null, balanceCents: 12_000_00 },
      ],
      invoices: [
        { id: 'i1', customerRef: null, customerName: 'Acme', dueDate: addDays(TODAY, 30), balanceCents: 20_000_00 },
      ],
    });
    const { days, lowest } = buildForecast(input);
    expect(lowest.projectedBalanceCents).toBe(18_000_00);
    const breach = firstBreach(days, 25_000_00);
    expect(breach?.date).toBe(addDays(TODAY, 10));
    expect(firstBreach(days, 10_000_00)).toBeNull();
  });

  it('is deterministic: same input, same output', () => {
    const input = baseInput({
      invoices: [
        { id: 'i1', customerRef: 'c', customerName: 'A', dueDate: addDays(TODAY, 12), balanceCents: 9_99 },
      ],
      customerLateness: { c: 4.6 },
    });
    expect(buildForecast(input)).toEqual(buildForecast(input));
  });
});
