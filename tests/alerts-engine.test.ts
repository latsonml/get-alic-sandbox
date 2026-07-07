import { describe, expect, it } from 'vitest';
import {
  evaluateAlertConditions,
  financingOffersForShortfall,
  type AlertSettingsInput,
} from '../supabase/functions/_shared/alerts-engine.ts';
import { addDays, type ForecastDay } from '../supabase/functions/_shared/forecast-engine.ts';

const TODAY = '2026-07-06';
const SETTINGS: AlertSettingsInput = {
  minBalanceCents: 2_500_000,
  minRunwayDays: 30,
  advanceWarningDays: 14,
  enabled: true,
};

function days(balances: number[]): ForecastDay[] {
  return balances.map((b, i) => ({
    date: addDays(TODAY, i + 1),
    netCents: 0,
    projectedBalanceCents: b,
  }));
}

describe('evaluateAlertConditions', () => {
  it('fires balance_threshold with the spec message shape', () => {
    const series = days([...Array(41).fill(5_000_000), 2_400_000]);
    const findings = evaluateAlertConditions(series, SETTINGS, TODAY);
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('balance_threshold');
    expect(findings[0].message).toContain('fall below $25,000');
    expect(findings[0].message).toContain('42 days from now');
  });

  it('fires negative_balance and runway together when runway is short', () => {
    const series = days([2_000_000, 1_000_000, -100_000]);
    const findings = evaluateAlertConditions(series, SETTINGS, TODAY);
    const types = findings.map((f) => f.type);
    expect(types).toContain('balance_threshold');
    expect(types).toContain('negative_balance');
    expect(types).toContain('runway_threshold');
    expect(findings.find((f) => f.type === 'runway_threshold')?.message).toContain('3 days');
  });

  it('no runway alert when the negative day is beyond the minimum runway', () => {
    const series = days([...Array(45).fill(3_000_000), -1]);
    const findings = evaluateAlertConditions(series, SETTINGS, TODAY);
    expect(findings.map((f) => f.type)).toEqual(['balance_threshold', 'negative_balance']);
  });

  it('healthy forecast fires nothing; disabled settings fire nothing', () => {
    const healthy = days(Array(90).fill(10_000_000));
    expect(evaluateAlertConditions(healthy, SETTINGS, TODAY)).toHaveLength(0);
    const breach = days([1_000]);
    expect(evaluateAlertConditions(breach, { ...SETTINGS, enabled: false }, TODAY)).toHaveLength(0);
  });
});

describe('financingOffersForShortfall', () => {
  it('ranks collect-A/R first when overdue receivables exist', () => {
    const offers = financingOffersForShortfall(1_500_000, 3_245_000);
    expect(offers[0].offer_type).toBe('collect_receivables');
    expect(offers[0].detail).toContain('$32,450');
    expect(offers.map((o) => o.offer_type)).toEqual([
      'collect_receivables',
      'line_of_credit',
      'term_loan',
      'invoice_factoring',
      'sba_loan',
    ]);
  });

  it('omits collect-A/R when nothing is overdue', () => {
    const offers = financingOffersForShortfall(1_500_000, 0);
    expect(offers[0].offer_type).toBe('line_of_credit');
    expect(offers).toHaveLength(4);
  });

  it('time-to-fund ordering is cheapest-healthiest first, not fastest', () => {
    const offers = financingOffersForShortfall(1_000_000, 0);
    const sba = offers.find((o) => o.offer_type === 'sba_loan');
    expect(sba?.est_time_to_fund_days).toBe(45);
  });
});
