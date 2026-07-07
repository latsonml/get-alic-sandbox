'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buttonVariants } from '@/components/ui/button';
import { formatDay, formatDayLong, moneyAxisLabel } from '@/lib/format';
import { formatCents, cn } from '@/lib/utils';

/* Amber = projection (an estimate, never red); brand green = actuals. */
const PROJECTION_COLOR = '#b45309'; // amber-700 — 4.5:1-safe when reused as text

export interface TimelinePoint {
  date: string; // yyyy-mm-dd
  actual?: number; // cents, up to and including today
  projected?: number; // cents, today onward
}

interface CashChartCardProps {
  points: TimelinePoint[];
  todayIso: string;
  cashCents: number;
  bufferCents: number;
  breachDate: string | null;
  breachCents: number | null;
  lowestCents: number;
  lowestDate: string;
}

const RANGES = [30, 90] as const;

function toTs(date: string): number {
  return new Date(`${date}T00:00:00`).getTime();
}

function monthTicks(points: { ts: number; date: string }[]): number[] {
  const ticks: number[] = [];
  let lastMonth = '';
  for (const p of points) {
    const month = p.date.slice(0, 7);
    if (month !== lastMonth) {
      ticks.push(p.ts);
      lastMonth = month;
    }
  }
  return ticks;
}

export function CashChartCard({
  points,
  todayIso,
  cashCents,
  bufferCents,
  breachDate,
  breachCents,
  lowestCents,
  lowestDate,
}: CashChartCardProps) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(90);

  const visible = useMemo(() => {
    const end = new Date(`${todayIso}T00:00:00`);
    end.setDate(end.getDate() + range);
    const endIso = end.toISOString().slice(0, 10);
    return points.filter((p) => p.date <= endIso).map((p) => ({ ...p, ts: toTs(p.date) }));
  }, [points, range, todayIso]);

  const ticks = useMemo(() => monthTicks(visible), [visible]);
  const bufferLabel = formatCents(bufferCents, { showCents: false });
  const breachVisible = breachDate !== null && visible.some((p) => p.date === breachDate);

  const ariaLabel = breachDate
    ? `Cash balance chart: currently ${formatCents(cashCents, { showCents: false })}, projected to fall below the ${bufferLabel} buffer on ${formatDayLong(breachDate)}`
    : `Cash balance chart: currently ${formatCents(cashCents, { showCents: false })}, projected to stay above the ${bufferLabel} buffer`;

  return (
    <section className="rounded-2xl border border-stroke bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight">Cash — actual and projected</h2>
          <p className="mt-1 text-xs text-ink-muted">
            {breachDate ? (
              <>
                Projected to cross your {bufferLabel} buffer on{' '}
                <span className="font-medium text-amber-700">{formatDay(breachDate)}</span> · lowest
                point <span className="money">{formatCents(lowestCents, { showCents: false })}</span>{' '}
                on {formatDay(lowestDate)}
              </>
            ) : (
              <>Projected to stay above your {bufferLabel} buffer for the next 90 days</>
            )}
          </p>
        </div>
        <div
          className="flex shrink-0 overflow-hidden rounded-lg border border-stroke"
          role="group"
          aria-label="Chart range"
        >
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              aria-pressed={range === r}
              className={cn(
                'px-2.5 py-1 text-xs transition-colors',
                range === r ? 'bg-ink text-white' : 'bg-white text-ink-muted hover:text-ink',
              )}
            >
              {r}d
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 h-40 w-full sm:h-64" role="img" aria-label={ariaLabel}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={visible} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
            <XAxis
              dataKey="ts"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              ticks={ticks}
              tickFormatter={(ts: number) =>
                new Date(ts).toLocaleDateString('en-US', { month: 'short' })
              }
              tick={{ fill: 'var(--color-ink-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              interval={0}
            />
            <YAxis
              tickFormatter={moneyAxisLabel}
              tick={{ fill: 'var(--color-ink-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={46}
              domain={[
                (dataMin: number) => Math.min(dataMin, bufferCents) * 0.9,
                (dataMax: number) => dataMax * 1.02,
              ]}
            />
            <Tooltip
              cursor={{ stroke: 'var(--color-ink-muted)', strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as TimelinePoint;
                const value = p.date <= todayIso ? p.actual : p.projected;
                if (value == null) return null;
                const isProjection = p.date > todayIso;
                return (
                  <div className="rounded-xl border border-stroke bg-white px-3 py-2">
                    <p className="text-xs text-ink-muted">
                      {formatDay(p.date)}
                      {isProjection ? ' · projected' : ''}
                    </p>
                    <p
                      className={cn(
                        'money text-sm font-semibold',
                        isProjection && 'text-amber-700',
                      )}
                    >
                      {formatCents(value)}
                    </p>
                  </div>
                );
              }}
            />
            <ReferenceLine
              y={bufferCents}
              stroke="var(--color-ink-muted)"
              strokeOpacity={0.6}
              strokeDasharray="5 4"
              strokeWidth={1}
              label={{
                value: `Buffer ${bufferLabel}`,
                position: 'insideBottomLeft',
                fill: 'var(--color-ink-muted)',
                fontSize: 11,
              }}
            />
            <ReferenceLine
              x={toTs(todayIso)}
              stroke="var(--color-stroke)"
              strokeWidth={1}
              label={{
                value: 'Today',
                position: 'insideTopLeft',
                fill: 'var(--color-ink-muted)',
                fontSize: 11,
              }}
            />
            <Line
              type="monotone"
              dataKey="actual"
              stroke="var(--color-brand)"
              strokeWidth={2.5}
              dot={false}
              isAnimationActive
              animationDuration={500}
            />
            <Line
              type="monotone"
              dataKey="projected"
              stroke={PROJECTION_COLOR}
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={false}
              isAnimationActive
              animationDuration={700}
            />
            {breachVisible && breachCents !== null && breachDate !== null && (
              <ReferenceDot
                x={toTs(breachDate)}
                y={breachCents}
                r={4}
                fill={PROJECTION_COLOR}
                stroke="white"
                strokeWidth={1.5}
                label={{
                  value: formatDay(breachDate),
                  position: 'bottom',
                  fill: PROJECTION_COLOR,
                  fontSize: 11,
                }}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-stroke pt-4">
        <Link href="/forecast" className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }))}>
          View forecast detail
        </Link>
        <Link
          href="/financing"
          className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }))}
        >
          Compare financing options
        </Link>
      </div>
    </section>
  );
}
