/**
 * Scenario engine — applies toggleable what-if items over baseline forecast
 * events and reprojects. Pure TS with zero imports beyond the forecast
 * engine, so the browser runs it for instant toggle recompute (no server
 * round-trip) and tests pin the math.
 */

import {
  addDays,
  addMonthsClamped,
  projectDaily,
  type ForecastDay,
  type ForecastEvent,
} from './forecast-engine.ts';

export type ScenarioItemType =
  | 'delayed_receivable'
  | 'new_expense'
  | 'new_hire'
  | 'financing_draw'
  | 'cost_cut'
  | 'one_time_expense'
  | 'one_time_income';

export interface ScenarioItem {
  id: string;
  itemType: ScenarioItemType;
  name: string;
  amountCents: number | null; // positive magnitude; sign derived from type
  startDate: string | null;
  endDate: string | null;
  shiftDays: number | null; // delayed_receivable
  recurrence: 'none' | 'weekly' | 'biweekly' | 'monthly';
  invoiceId: string | null; // delayed_receivable
  params: Record<string, unknown>;
}

export interface ScenarioComparison {
  baselineDays: ForecastDay[];
  scenarioDays: ForecastDay[];
  baselineLowest: ForecastDay;
  scenarioLowest: ForecastDay;
  deltaLowestCents: number;
  baselineBreachDate: string | null;
  scenarioBreachDate: string | null;
  /** positive = shortfall moved closer by N days; null when neither breaches */
  shortfallMovedDays: number | null;
}

function expandRecurrence(
  start: string,
  recurrence: ScenarioItem['recurrence'],
  today: string,
  end: string,
  endDate: string | null,
): string[] {
  if (recurrence === 'none') {
    return start > today && start <= end && (!endDate || start <= endDate) ? [start] : [];
  }
  const out: string[] = [];
  let d = start;
  let guard = 0;
  while (d <= end && guard++ < 1000) {
    if (d > today && (!endDate || d <= endDate)) out.push(d);
    d = recurrence === 'monthly' ? addMonthsClamped(d, 1) : addDays(d, recurrence === 'weekly' ? 7 : 14);
  }
  return out;
}

/** Amortized monthly payment for a financing draw (integer cents). */
export function monthlyRepaymentCents(
  principalCents: number,
  aprPercent: number,
  termMonths: number,
): number {
  if (termMonths <= 0) return 0;
  const r = aprPercent / 100 / 12;
  if (r === 0) return Math.round(principalCents / termMonths);
  const factor = Math.pow(1 + r, termMonths);
  return Math.round((principalCents * r * factor) / (factor - 1));
}

/**
 * Transform baseline events according to one scenario item.
 * Returns the events to ADD; `mutate` may also modify existing events
 * (delay/scale) in place on the copy provided.
 */
export function applyScenarioItems(
  baselineEvents: ForecastEvent[],
  items: ScenarioItem[],
  today: string,
  horizonDays: number,
): ForecastEvent[] {
  const end = addDays(today, horizonDays);
  // deep-enough copy: events are flat objects
  let events: ForecastEvent[] = baselineEvents.map((e) => ({ ...e }));

  for (const item of items) {
    switch (item.itemType) {
      case 'delayed_receivable': {
        const shift = item.shiftDays ?? 30;
        events = events.flatMap((e) => {
          if (e.source !== 'invoice') return [e];
          if (item.invoiceId && e.sourceId !== item.invoiceId) return [e];
          if (!item.invoiceId && item.name && !e.description.includes(item.name)) return [e];
          const newDate = addDays(e.date, shift);
          if (newDate > end) return []; // slips past the horizon entirely
          return [{ ...e, date: newDate, description: `${e.description} (delayed ${shift}d)` }];
        });
        break;
      }

      case 'one_time_expense':
      case 'one_time_income': {
        const date = item.startDate;
        const magnitude = Math.abs(item.amountCents ?? 0);
        if (date && date > today && date <= end && magnitude) {
          events.push({
            date,
            amountCents: item.itemType === 'one_time_income' ? magnitude : -magnitude,
            source: 'manual',
            sourceId: item.id,
            description: item.name,
          });
        }
        break;
      }

      case 'new_expense':
      case 'new_hire': {
        const magnitude = Math.abs(item.amountCents ?? 0);
        if (!item.startDate || !magnitude) break;
        const recurrence = item.itemType === 'new_hire' ? 'monthly' : item.recurrence === 'none' ? 'monthly' : item.recurrence;
        for (const date of expandRecurrence(item.startDate, recurrence, today, end, item.endDate)) {
          events.push({
            date,
            amountCents: -magnitude,
            source: 'manual',
            sourceId: item.id,
            description: item.name,
          });
        }
        break;
      }

      case 'financing_draw': {
        const principal = Math.abs(item.amountCents ?? 0);
        if (!item.startDate || !principal) break;
        if (item.startDate > today && item.startDate <= end) {
          events.push({
            date: item.startDate,
            amountCents: principal,
            source: 'manual',
            sourceId: item.id,
            description: `${item.name} — draw`,
          });
        }
        const termMonths = Number(item.params.termMonths ?? 12);
        const apr = Number(item.params.aprPercent ?? 12);
        const payment =
          Number(item.params.monthlyPaymentCents) ||
          monthlyRepaymentCents(principal, apr, termMonths);
        let payDate = addMonthsClamped(item.startDate, 1);
        for (let k = 0; k < termMonths && payDate <= end; k++) {
          if (payDate > today) {
            events.push({
              date: payDate,
              amountCents: -payment,
              source: 'manual',
              sourceId: item.id,
              description: `${item.name} — repayment`,
            });
          }
          payDate = addMonthsClamped(payDate, 1);
        }
        break;
      }

      case 'cost_cut': {
        const percent = Number(item.params.percent ?? 0);
        if (percent > 0) {
          const from = item.startDate ?? today;
          events = events.map((e) => {
            if (e.amountCents >= 0) return e;
            if (e.source !== 'recurring' && e.source !== 'bill') return e;
            if (e.date < from) return e;
            return {
              ...e,
              amountCents: Math.round(e.amountCents * (1 - percent / 100)),
              description: `${e.description} (−${percent}%)`,
            };
          });
        } else if (item.amountCents && item.startDate) {
          // fixed monthly savings
          for (const date of expandRecurrence(item.startDate, 'monthly', today, end, item.endDate)) {
            events.push({
              date,
              amountCents: Math.abs(item.amountCents),
              source: 'manual',
              sourceId: item.id,
              description: item.name,
            });
          }
        }
        break;
      }
    }
  }

  return events.sort((a, b) => a.date.localeCompare(b.date));
}

export function compareScenarios(
  baseBalanceCents: number,
  baselineEvents: ForecastEvent[],
  items: ScenarioItem[],
  today: string,
  horizonDays: number,
  bufferCents: number,
): ScenarioComparison {
  const scenarioEvents = applyScenarioItems(baselineEvents, items, today, horizonDays);
  const baselineDays = projectDaily(baseBalanceCents, baselineEvents, today, horizonDays);
  const scenarioDays = projectDaily(baseBalanceCents, scenarioEvents, today, horizonDays);

  const lowestOf = (days: ForecastDay[]) =>
    days.reduce(
      (min, d) => (d.projectedBalanceCents < min.projectedBalanceCents ? d : min),
      days[0] ?? { date: today, netCents: 0, projectedBalanceCents: baseBalanceCents },
    );
  const breachOf = (days: ForecastDay[]) =>
    days.find((d) => d.projectedBalanceCents < bufferCents)?.date ?? null;

  const baselineLowest = lowestOf(baselineDays);
  const scenarioLowest = lowestOf(scenarioDays);
  const baselineBreachDate = breachOf(baselineDays);
  const scenarioBreachDate = breachOf(scenarioDays);

  let shortfallMovedDays: number | null = null;
  if (baselineBreachDate && scenarioBreachDate) {
    shortfallMovedDays = Math.round(
      (new Date(`${baselineBreachDate}T00:00:00Z`).getTime() -
        new Date(`${scenarioBreachDate}T00:00:00Z`).getTime()) /
        86_400_000,
    );
  } else if (!baselineBreachDate && scenarioBreachDate) {
    shortfallMovedDays = Number.POSITIVE_INFINITY; // scenario CREATES a shortfall
  } else if (baselineBreachDate && !scenarioBreachDate) {
    shortfallMovedDays = Number.NEGATIVE_INFINITY; // scenario REMOVES the shortfall
  }

  return {
    baselineDays,
    scenarioDays,
    baselineLowest,
    scenarioLowest,
    deltaLowestCents: scenarioLowest.projectedBalanceCents - baselineLowest.projectedBalanceCents,
    baselineBreachDate,
    scenarioBreachDate,
    shortfallMovedDays,
  };
}
