import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { formatCents, cn } from '@/lib/utils';

interface OverdueCustomer {
  name: string;
  balanceCents: number;
  daysOverdue: number;
  docNumber: string;
}

export function ReceivablesCard({
  overdueCents,
  topOverdue,
  shortfallCents,
}: {
  overdueCents: number;
  topOverdue: OverdueCustomer[];
  /** buffer minus lowest projected balance; null when no projected shortfall */
  shortfallCents: number | null;
}) {
  const listed = topOverdue.slice(0, 3);
  const listedCents = listed.reduce((s, c) => s + c.balanceCents, 0);
  const coveragePct =
    shortfallCents !== null && shortfallCents > 0
      ? Math.min(100, Math.round((listedCents / shortfallCents) * 100))
      : null;

  return (
    <section className="flex h-full flex-col rounded-2xl border border-stroke bg-white p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-tight">
          {overdueCents > 0 ? (
            <>Collect {formatCents(overdueCents, { showCents: false })} overdue</>
          ) : (
            'Receivables'
          )}
        </h2>
        <Link
          href="/invoices"
          className="shrink-0 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
        >
          All invoices
        </Link>
      </div>

      {listed.length > 0 ? (
        <ul className="mt-2 flex-1 divide-y divide-stroke">
          {listed.map((c) => (
            <li key={c.docNumber} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">{c.name}</p>
                <p className="money text-[11.5px] text-danger">
                  {c.daysOverdue} days overdue · {formatCents(c.balanceCents, { showCents: false })}
                </p>
              </div>
              <Link
                href="/invoices"
                className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'shrink-0')}
              >
                Chase
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 flex-1 text-sm text-ink-muted">Nothing overdue right now</p>
      )}

      {coveragePct !== null && listed.length > 0 && (
        <p className="mt-1 border-t border-stroke pt-3 text-[11.5px] text-ink-muted">
          Collecting these {listed.length} covers {coveragePct}% of your projected shortfall
        </p>
      )}
    </section>
  );
}
