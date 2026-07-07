/**
 * Alert evaluation — pure logic over the projected daily balances.
 * Three conditions per spec: minimum-balance breach, negative balance, and
 * days-of-runway. Messages are user-facing copy.
 */

import { daysBetween, type ForecastDay } from './forecast-engine.ts';

export interface AlertSettingsInput {
  minBalanceCents: number;
  minRunwayDays: number;
  advanceWarningDays: number;
  enabled: boolean;
}

export type AlertKind = 'balance_threshold' | 'negative_balance' | 'runway_threshold';

export interface AlertFinding {
  type: AlertKind;
  message: string;
  projectedDate: string;
  projectedBalanceCents: number;
}

function usd(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

function friendly(dateIso: string): string {
  return new Date(`${dateIso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function evaluateAlertConditions(
  days: ForecastDay[],
  settings: AlertSettingsInput,
  today: string,
): AlertFinding[] {
  if (!settings.enabled || !days.length) return [];
  const findings: AlertFinding[] = [];

  const breach = days.find((d) => d.projectedBalanceCents < settings.minBalanceCents);
  if (breach) {
    const inDays = daysBetween(today, breach.date);
    findings.push({
      type: 'balance_threshold',
      projectedDate: breach.date,
      projectedBalanceCents: breach.projectedBalanceCents,
      message: `Your balance is projected to fall below ${usd(settings.minBalanceCents)} on ${friendly(breach.date)} — ${inDays} day${inDays === 1 ? '' : 's'} from now.`,
    });
  }

  const negative = days.find((d) => d.projectedBalanceCents < 0);
  if (negative) {
    const inDays = daysBetween(today, negative.date);
    findings.push({
      type: 'negative_balance',
      projectedDate: negative.date,
      projectedBalanceCents: negative.projectedBalanceCents,
      message: `Your balance is projected to go negative on ${friendly(negative.date)} — ${inDays} day${inDays === 1 ? '' : 's'} from now.`,
    });
    if (inDays < settings.minRunwayDays) {
      findings.push({
        type: 'runway_threshold',
        projectedDate: negative.date,
        projectedBalanceCents: negative.projectedBalanceCents,
        message: `Projected runway is ${inDays} day${inDays === 1 ? '' : 's'} — below your ${settings.minRunwayDays}-day minimum.`,
      });
    }
  }

  return findings;
}

/** Financing option catalog, ranked cheapest/healthiest → most expensive. */
export function financingOffersForShortfall(gapCents: number, overdueArCents: number) {
  const roundUp = (c: number) => Math.max(1000000, Math.ceil(c / 500000) * 500000); // ≥$10k, $5k steps
  const target = roundUp(gapCents * 1.25);
  const offers = [];
  if (overdueArCents > 0) {
    offers.push({
      offer_type: 'collect_receivables',
      partner_name: null,
      headline: 'Collect your overdue A/R first',
      detail: `You have ${usd(overdueArCents)} in overdue invoices. Chasing them costs nothing and needs no approval.`,
      amount_min_cents: overdueArCents,
      amount_max_cents: overdueArCents,
      est_time_to_fund_days: 7,
      cost_note: "Free — it's already your money.",
      cta_url: '/invoices',
    });
  }
  offers.push(
    {
      offer_type: 'line_of_credit',
      partner_name: 'Placeholder Partner',
      headline: 'Business line of credit',
      detail: 'Draw only what you need, repay as cash comes in. Healthiest borrowing option for short gaps.',
      amount_min_cents: Math.min(2500000, target),
      amount_max_cents: target,
      est_time_to_fund_days: 10,
      cost_note: 'Typically 8–24% APR.',
      cta_url: null,
    },
    {
      offer_type: 'term_loan',
      partner_name: 'Placeholder Partner',
      headline: 'Term loan',
      detail: 'Fixed monthly payments over 1–5 years. Good for planned investments, workable for gaps.',
      amount_min_cents: target,
      amount_max_cents: target * 3,
      est_time_to_fund_days: 14,
      cost_note: 'Typically 9–28% APR.',
      cta_url: null,
    },
    {
      offer_type: 'invoice_factoring',
      partner_name: 'Placeholder Partner',
      headline: 'Invoice factoring',
      detail: 'Advance against your open invoices. Fast, but you give up 1–5% of each invoice.',
      amount_min_cents: Math.min(1000000, target),
      amount_max_cents: target,
      est_time_to_fund_days: 4,
      cost_note: 'Effective cost 15–35% APR equivalent.',
      cta_url: null,
    },
    {
      offer_type: 'sba_loan',
      partner_name: 'Placeholder Partner',
      headline: 'SBA loan',
      detail: 'Cheapest long-term capital, but slow — best started well before you need it.',
      amount_min_cents: target,
      amount_max_cents: target * 5,
      est_time_to_fund_days: 45,
      cost_note: 'Typically prime + 2.25–4.75%.',
      cta_url: null,
    },
  );
  return offers;
}
