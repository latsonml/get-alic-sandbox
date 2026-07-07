import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { effectiveAprEquivalent } from '@/lib/finance';
import { formatDay, formatDayLong } from '@/lib/format';
import { formatCents, cn } from '@/lib/utils';
import { FadeIn } from '@/components/motion/fade-in';
import { AnimatedMoney } from '@/components/motion/animated-money';
import { ProgressRing } from '@/components/motion/progress-ring';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CustomPeriodRun, PaymentConfirm, ReconEmailButton, ReconStatusActions, TagDebit } from './actions';

export const metadata = { title: 'Advance' };

interface ExtractionField {
  value: unknown;
  confidence: number;
}

const RECON_STATUS: Record<string, { label: string; variant: 'brand' | 'neutral' | 'warning' | 'danger' }> = {
  draft: { label: 'Draft — review', variant: 'warning' },
  sent: { label: 'Sent', variant: 'neutral' },
  funder_responded: { label: 'Funder responded', variant: 'neutral' },
  refunded: { label: 'Refunded', variant: 'brand' },
  disputed: { label: 'Disputed', variant: 'danger' },
  closed: { label: 'Closed', variant: 'neutral' },
};

export default async function AdvanceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { org, entitlements } = await getOrgContext();
  const supabase = await createClient();

  const { data: position } = await supabase
    .from('mca_positions')
    .select('*')
    .eq('id', id)
    .eq('organization_id', org.id)
    .maybeSingle();
  if (!position) notFound();

  const [{ data: payments }, { data: recons }, { data: reconEmails }, { data: candidateTxns }] =
    await Promise.all([
      supabase
        .from('mca_payments')
        .select('id, amount_cents, payment_date, matched_by, confirmed')
        .eq('position_id', id)
        .order('payment_date', { ascending: false })
        .limit(30),
      supabase
        .from('reconciliations')
        .select('*')
        .eq('position_id', id)
        .order('period_start', { ascending: false }),
      supabase
        .from('reconciliation_emails')
        .select('reconciliation_id, sent_at, status')
        .eq('organization_id', org.id),
      supabase
        .from('bank_transactions')
        .select('id, txn_date, amount_cents, name, merchant_name')
        .eq('organization_id', org.id)
        .eq('removed', false)
        .lt('amount_cents', 0)
        .gte('txn_date', position.funded_date)
        .order('txn_date', { ascending: false })
        .limit(60),
    ]);

  const taggedTxnIds = new Set((payments ?? []).map((p) => p.id));
  const { data: allTagged } = await supabase
    .from('mca_payments')
    .select('bank_transaction_id')
    .eq('organization_id', org.id);
  const taggedBankIds = new Set((allTagged ?? []).map((t) => t.bank_transaction_id));
  const candidates = (candidateTxns ?? [])
    .filter((t) => !taggedBankIds.has(t.id))
    .slice(0, 20)
    .map((t) => ({
      id: t.id,
      amountCents: -t.amount_cents,
      date: t.txn_date,
      label: `${formatDay(t.txn_date)} · ${t.merchant_name ?? t.name} · ${formatCents(-t.amount_cents)}`,
    }));

  const confirmedPaid = (payments ?? []).filter((p) => p.confirmed).reduce((s, p) => s + p.amount_cents, 0);
  const { data: allConfirmed } = await supabase
    .from('mca_payments')
    .select('amount_cents')
    .eq('position_id', id)
    .eq('confirmed', true);
  const totalPaid = (allConfirmed ?? []).reduce((s, p) => s + p.amount_cents, 0) || confirmedPaid;

  const recoveries = (recons ?? [])
    .filter((r) => r.status === 'refunded')
    .reduce((s, r) => s + (r.refunded_amount_cents ?? 0), 0);

  const periodsPerYear = position.payment_frequency === 'daily' ? 260 : 52;
  const totalPayments = position.payment_amount_cents
    ? Math.round(position.payback_amount_cents / position.payment_amount_cents)
    : 0;
  const apr = effectiveAprEquivalent(
    position.funded_amount_cents,
    position.payment_amount_cents ?? 0,
    totalPayments,
    periodsPerYear,
  );

  const extraction = (position.extraction ?? {}) as Record<string, ExtractionField>;
  const emailByRecon = new Map((reconEmails ?? []).map((e) => [e.reconciliation_id, e]));

  const termRows = [
    { key: 'funder_name', label: 'Funder', value: position.funder_name },
    { key: 'funded_amount_cents', label: 'Funded amount', value: formatCents(position.funded_amount_cents) },
    { key: 'factor_rate', label: 'Factor rate', value: Number(position.factor_rate).toFixed(2) },
    { key: 'payback_amount_cents', label: 'Payback amount', value: formatCents(position.payback_amount_cents) },
    {
      key: 'specified_percentage',
      label: 'Specified percentage',
      value: `${(Number(position.specified_percentage) * 100).toFixed(1)}% of receipts`,
    },
    { key: 'funded_date', label: 'Funded', value: formatDayLong(position.funded_date) },
    {
      key: 'payment_amount_cents',
      label: 'Payment',
      value: position.payment_amount_cents
        ? `${formatCents(position.payment_amount_cents)} ${position.payment_frequency ?? ''}`
        : '—',
    },
    { key: 'reconciliation_email', label: 'Reconciliation contact', value: position.reconciliation_email ?? '—' },
  ];

  return (
    <div>
      <Link href="/advances" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Advances
      </Link>

      {/* summary */}
      <FadeIn index={0}>
        <div className="rounded-2xl border border-stroke bg-white p-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-5">
              <ProgressRing
                fraction={position.payback_amount_cents > 0 ? totalPaid / position.payback_amount_cents : 0}
                size={84}
              />
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="font-display text-2xl tracking-tight">{position.funder_name}</h1>
                  {position.is_demo && <Badge variant="demo">Demo</Badge>}
                </div>
                <p className="money mt-1 text-sm text-ink-muted">
                  {formatCents(totalPaid, { showCents: false })} of{' '}
                  {formatCents(position.payback_amount_cents, { showCents: false })} repaid
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-6 sm:text-right">
              <div>
                <p className="text-xs text-ink-muted">Effective APR equivalent</p>
                <p className="money text-2xl font-semibold text-danger">
                  {apr !== null ? `~${Math.round(apr * 100)}%` : '—'}
                </p>
                <p className="text-[11px] text-ink-muted">educational estimate</p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Recovered</p>
                <AnimatedMoney cents={recoveries} className="text-2xl font-semibold" />
                <p className="text-[11px] text-ink-muted">via reconciliation</p>
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-xl bg-offwhite p-4">
            {position.reconciliation_clause_found ? (
              <>
                <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
                  Reconciliation provision {position.reconciliation_clause_section ? `· ${position.reconciliation_clause_section}` : ''}
                </p>
                <blockquote className="mt-2 border-l-2 border-brand pl-3 text-sm italic text-ink-muted">
                  “{position.reconciliation_clause_text}”
                </blockquote>
                {position.reconciliation_procedure && (
                  <p className="mt-2 text-xs text-ink-muted">{position.reconciliation_procedure}</p>
                )}
              </>
            ) : (
              <p className="text-sm font-medium text-warning">
                No reconciliation right detected — refund requests are disabled for this position.
                Review the contract.
              </p>
            )}
          </div>
        </div>
      </FadeIn>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* terms */}
        <FadeIn index={1}>
          <div className="rounded-2xl border border-stroke bg-white p-6">
            <h2 className="mb-1 text-sm font-semibold">Contract terms</h2>
            <p className="mb-4 text-xs text-ink-muted">
              Confirmed at upload; per-field extraction confidence shown where available.
            </p>
            <ul className="divide-y divide-stroke/70">
              {termRows.map((row) => (
                <li key={row.key} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="text-ink-muted">{row.label}</span>
                  <span className="flex items-center gap-2 font-medium">
                    <span className="money">{row.value}</span>
                    {extraction[row.key]?.confidence != null && (
                      <Badge variant={extraction[row.key].confidence >= 0.95 ? 'brand' : 'warning'} className="money">
                        {Math.round(extraction[row.key].confidence * 100)}%
                      </Badge>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </FadeIn>

        {/* payments */}
        <FadeIn index={2}>
          <div className="rounded-2xl border border-stroke bg-white p-6">
            <h2 className="mb-1 text-sm font-semibold">Detected funder debits</h2>
            <p className="mb-4 text-xs text-ink-muted">
              Matched by merchant, amount, and cadence — confirm anything flagged.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Match</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(payments ?? []).map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="whitespace-nowrap text-ink-muted">{formatDay(p.payment_date)}</TableCell>
                    <TableCell>
                      {p.confirmed ? (
                        <Badge variant="brand">Confirmed · {p.matched_by}</Badge>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <Badge variant="warning">Needs review</Badge>
                          <PaymentConfirm paymentId={p.id} />
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="money whitespace-nowrap text-right font-medium">
                      {formatCents(p.amount_cents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TagDebit positionId={id} orgId={org.id} candidates={candidates} />
          </div>
        </FadeIn>
      </div>

      {/* reconciliations */}
      <FadeIn index={3}>
        <div className="mt-6 rounded-2xl border border-stroke bg-white p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Reconciliations</h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Heron-derived revenue × {(Number(position.specified_percentage) * 100).toFixed(1)}% vs. actual
                debits. Positive variance = you overpaid.
              </p>
            </div>
            <CustomPeriodRun positionId={id} />
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Revenue</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Owed</TableHead>
                <TableHead className="text-right">Debited</TableHead>
                <TableHead className="text-right">Variance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(recons ?? []).map((r) => {
                const st = RECON_STATUS[r.status] ?? { label: r.status, variant: 'neutral' as const };
                return (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap font-medium">
                      {formatDay(r.period_start)} – {formatDay(r.period_end)}
                    </TableCell>
                    <TableCell className="money hidden whitespace-nowrap text-right sm:table-cell">
                      {formatCents(r.revenue_cents, { showCents: false })}
                    </TableCell>
                    <TableCell className="money hidden whitespace-nowrap text-right sm:table-cell">
                      {formatCents(r.calculated_owed_cents)}
                    </TableCell>
                    <TableCell className="money whitespace-nowrap text-right">
                      {formatCents(r.actual_paid_cents)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'money whitespace-nowrap text-right font-semibold',
                        r.variance_cents > 0 ? 'text-danger' : 'text-ink-muted',
                      )}
                    >
                      {r.variance_cents > 0 ? '+' : ''}
                      {formatCents(r.variance_cents)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={st.variant}>{st.label}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {r.status === 'draft' && r.variance_cents > 0 ? (
                        <ReconEmailButton
                          reconciliationId={r.id}
                          clauseFound={Boolean(position.reconciliation_clause_found)}
                          disabled={entitlements.readOnly}
                        />
                      ) : ['sent', 'funder_responded'].includes(r.status) ? (
                        <ReconStatusActions reconciliationId={r.id} status={r.status} />
                      ) : emailByRecon.has(r.id) ? (
                        <span className="text-xs text-ink-muted">
                          emailed {formatDay(emailByRecon.get(r.id)!.sent_at ?? '')}
                        </span>
                      ) : (
                        <span className="text-xs text-ink-muted">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {(recons ?? []).some((r) => r.status === 'draft' && r.variance_cents > 0 && r.methodology) && (
            <p className="mt-4 text-xs text-ink-muted">
              Every figure is backed by the per-month Heron revenue breakdown stored with the
              reconciliation — the same numbers cited in the refund request.
            </p>
          )}
        </div>
      </FadeIn>
    </div>
  );
}
