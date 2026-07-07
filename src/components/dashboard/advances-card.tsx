import Link from 'next/link';
import { formatCents } from '@/lib/utils';

export function AdvancesCard({
  funderName,
  paidCents,
  paybackCents,
  recoveriesCents,
}: {
  funderName: string;
  paidCents: number;
  paybackCents: number;
  recoveriesCents: number;
}) {
  const pct = paybackCents > 0 ? Math.min(100, Math.round((paidCents / paybackCents) * 100)) : 0;

  return (
    <section className="flex h-full flex-col rounded-2xl border border-stroke bg-white p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Advances</h2>
        <Link
          href="/advances"
          className="shrink-0 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
        >
          Detail
        </Link>
      </div>

      <div className="mt-4 flex-1">
        <p className="truncate text-[13px] font-medium">{funderName}</p>
        <div
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stroke/60"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${funderName} repayment progress`}
        >
          <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
        </div>
        <p className="money mt-2 text-[11.5px] text-ink-muted">
          {pct}% repaid · {formatCents(paidCents, { showCents: false })} of{' '}
          {formatCents(paybackCents, { showCents: false })}
        </p>
      </div>

      <p className="mt-4 border-t border-stroke pt-3 text-[11.5px] text-ink-muted">
        Recovered from funders:{' '}
        <span className="money font-medium text-ink">
          {formatCents(recoveriesCents, { showCents: false })}
        </span>
      </p>
    </section>
  );
}
