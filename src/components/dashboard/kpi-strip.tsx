import Link from 'next/link';
import { formatCents, cn } from '@/lib/utils';
import { formatDay } from '@/lib/format';

interface KpiCardProps {
  href: string;
  label: string;
  value: string;
  context: string;
  ariaLabel: string;
  tone?: 'neutral' | 'amber';
  valueClassName?: string;
}

function KpiCard({
  href,
  label,
  value,
  context,
  ariaLabel,
  tone = 'neutral',
  valueClassName,
}: KpiCardProps) {
  const amber = tone === 'amber';
  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      className={cn(
        'flex flex-col gap-0.5 rounded-lg p-3 transition-colors',
        amber ? 'bg-amber-50 hover:bg-amber-100/70' : 'bg-offwhite hover:bg-stroke/40',
      )}
    >
      <span className={cn('text-[11px]', amber ? 'text-amber-800' : 'text-ink-muted')}>
        {label}
      </span>
      <span
        className={cn(
          'money text-xl font-medium tracking-tight',
          amber ? 'text-amber-900' : 'text-ink',
          valueClassName,
        )}
      >
        {value}
      </span>
      <span className={cn('text-[11px]', amber ? 'text-amber-800' : 'text-ink-muted')}>
        {context}
      </span>
    </Link>
  );
}

export interface KpiStripProps {
  cashCents: number;
  accountCount: number;
  daysToShortfall: number | null;
  bufferCents: number;
  breachDate: string | null;
  overdueCents: number;
  overdueCount: number;
  nextDebitCents: number | null;
  nextDebitDate: string | null;
  funderName: string | null;
}

/** Four clickable metric cards: cash, runway (the promoted shortfall alert), overdue A/R, next MCA debit. */
export function KpiStrip({
  cashCents,
  accountCount,
  daysToShortfall,
  bufferCents,
  breachDate,
  overdueCents,
  overdueCount,
  nextDebitCents,
  nextDebitDate,
  funderName,
}: KpiStripProps) {
  const hasShortfall = daysToShortfall !== null && breachDate !== null;
  const bufferLabel = formatCents(bufferCents, { showCents: false });

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        href="/accounts"
        label="Cash on hand"
        value={formatCents(cashCents, { showCents: false })}
        context={`${accountCount} account${accountCount === 1 ? '' : 's'}`}
        ariaLabel={`Cash on hand ${formatCents(cashCents, { showCents: false })} across ${accountCount} accounts`}
      />
      <KpiCard
        href="/forecast"
        label="Runway to buffer"
        tone={hasShortfall ? 'amber' : 'neutral'}
        value={hasShortfall ? `${daysToShortfall} days` : '90+ days'}
        context={
          hasShortfall
            ? `Below ${bufferLabel} on ${formatDay(breachDate)}`
            : 'No shortfall projected'
        }
        ariaLabel={
          hasShortfall
            ? `Runway to buffer ${daysToShortfall} days, below ${bufferLabel} on ${formatDay(breachDate)}`
            : 'Runway to buffer, no shortfall projected in the next 90 days'
        }
      />
      <KpiCard
        href="/invoices"
        label="Overdue A/R"
        value={formatCents(overdueCents, { showCents: false })}
        valueClassName={overdueCents > 0 ? 'text-rose-700' : undefined}
        context={`${overdueCount} invoice${overdueCount === 1 ? '' : 's'}`}
        ariaLabel={`Overdue accounts receivable ${formatCents(overdueCents, { showCents: false })} across ${overdueCount} invoices`}
      />
      <KpiCard
        href="/advances"
        label="Next MCA debit"
        value={nextDebitCents !== null ? formatCents(nextDebitCents, { showCents: false }) : '—'}
        context={
          nextDebitCents !== null && nextDebitDate && funderName
            ? `~${formatDay(nextDebitDate)} · ${funderName}`
            : 'No active advances'
        }
        ariaLabel={
          nextDebitCents !== null && nextDebitDate && funderName
            ? `Next MCA debit ${formatCents(nextDebitCents, { showCents: false })} around ${formatDay(nextDebitDate)} from ${funderName}`
            : 'Next MCA debit, no active advances'
        }
      />
    </div>
  );
}
