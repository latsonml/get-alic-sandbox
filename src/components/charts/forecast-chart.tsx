'use client';

import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDay, moneyAxisLabel } from '@/lib/format';
import { formatCents } from '@/lib/utils';

export interface ForecastPoint {
  date: string; // yyyy-mm-dd
  balance?: number; // projected balance, cents (future)
  actual?: number; // actual balance, cents (past)
}

interface ForecastChartProps {
  data: ForecastPoint[];
  bufferCents: number;
  /** compact = dashboard mini card (no axes/grid) */
  compact?: boolean;
}

/**
 * Projected-balance area chart with the dashed minimum-buffer line and a
 * rose-shaded region over the below-buffer window — the marketing-mock look.
 */
export function ForecastChart({ data, bufferCents, compact = false }: ForecastChartProps) {
  const breach = data.filter((p) => p.balance != null && p.balance < bufferCents);
  const breachStart = breach[0]?.date;
  const breachEnd = breach[breach.length - 1]?.date;
  const hasActual = data.some((p) => p.actual != null);

  return (
    <div className={compact ? 'h-36 w-full' : 'h-80 w-full'}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={compact ? { top: 4, right: 0, bottom: 0, left: 0 } : { top: 8, right: 8, bottom: 0, left: 8 }}
        >
          <defs>
            <linearGradient id="forecast-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.3} />
              <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          {!compact && (
            <CartesianGrid stroke="var(--color-stroke)" strokeDasharray="0" vertical={false} />
          )}
          <XAxis
            dataKey="date"
            hide={compact}
            tickFormatter={formatDay}
            tick={{ fill: 'var(--color-ink-muted)', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            minTickGap={48}
          />
          <YAxis
            hide={compact}
            tickFormatter={moneyAxisLabel}
            tick={{ fill: 'var(--color-ink-muted)', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={52}
            domain={[
              (dataMin: number) => Math.min(dataMin, bufferCents) * 0.9,
              'dataMax',
            ]}
          />
          <Tooltip
            cursor={{ stroke: 'var(--color-ink-muted)', strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as ForecastPoint;
              const value = p.balance ?? p.actual;
              if (value == null) return null;
              const below = p.balance != null && p.balance < bufferCents;
              return (
                <div className="rounded-xl border border-stroke bg-white px-3 py-2 shadow-sm">
                  <p className="text-xs text-ink-muted">
                    {formatDay(p.date)}
                    {p.actual != null && p.balance == null ? ' · actual' : ''}
                  </p>
                  <p className={`money text-sm font-semibold ${below ? 'text-danger' : ''}`}>
                    {formatCents(value)}
                  </p>
                  {below && <p className="text-[11px] text-danger">Below buffer</p>}
                </div>
              );
            }}
          />
          {breachStart && breachEnd && (
            <ReferenceArea
              x1={breachStart}
              x2={breachEnd}
              fill="var(--color-danger)"
              fillOpacity={0.07}
            />
          )}
          <ReferenceLine
            y={bufferCents}
            stroke="var(--color-ink-muted)"
            strokeDasharray="5 4"
            strokeWidth={1.25}
            label={
              compact
                ? undefined
                : {
                    value: `Buffer ${formatCents(bufferCents, { showCents: false })}`,
                    position: 'insideBottomLeft',
                    fill: 'var(--color-ink-muted)',
                    fontSize: 11,
                  }
            }
          />
          {hasActual && (
            <Area
              type="monotone"
              dataKey="actual"
              stroke="var(--color-ink-muted)"
              strokeWidth={1.75}
              fill="none"
              isAnimationActive
              animationDuration={500}
              dot={false}
            />
          )}
          <Area
            type="monotone"
            dataKey="balance"
            stroke="var(--color-brand)"
            strokeWidth={2}
            fill="url(#forecast-fill)"
            isAnimationActive
            animationDuration={700}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
