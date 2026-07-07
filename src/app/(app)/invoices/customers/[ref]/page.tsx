import Link from 'next/link';
import { ArrowLeft, CircleDollarSign, Mail, MessageSquare, FileText } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { formatDayLong } from '@/lib/format';
import { formatCents, cn } from '@/lib/utils';
import { FadeIn } from '@/components/motion/fade-in';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';

export const metadata = { title: 'Customer timeline' };

interface TimelineEntry {
  at: string; // iso timestamp or date
  icon: 'invoice' | 'email' | 'reply' | 'payment';
  title: string;
  detail: string;
}

export default async function CustomerTimelinePage({
  params,
}: {
  params: Promise<{ ref: string }>;
}) {
  const { ref } = await params;
  const customerRef = decodeURIComponent(ref);
  const { org } = await getOrgContext();
  const supabase = await createClient();

  const { data: invoices } = await supabase
    .from('invoices')
    .select('id, doc_number, customer_name, issue_date, due_date, amount_cents, balance_cents, status, paid_at')
    .eq('organization_id', org.id)
    .eq('customer_ref', customerRef)
    .order('issue_date', { ascending: false });

  const invoiceIds = (invoices ?? []).map((i) => i.id);
  const { data: emails } = invoiceIds.length
    ? await supabase
        .from('chase_emails')
        .select('subject, sent_at, replied_at, status, enrollment:chase_enrollments!inner (invoice_id)')
        .eq('organization_id', org.id)
        .in('chase_enrollments.invoice_id', invoiceIds)
    : { data: [] };

  const customerName = invoices?.[0]?.customer_name ?? customerRef;
  const outstanding = (invoices ?? [])
    .filter((i) => i.status === 'open' || i.status === 'partially_paid')
    .reduce((s, i) => s + i.balance_cents, 0);

  const entries: TimelineEntry[] = [];
  for (const inv of invoices ?? []) {
    if (inv.issue_date) {
      entries.push({
        at: inv.issue_date,
        icon: 'invoice',
        title: `Invoice #${inv.doc_number} issued`,
        detail: `${formatCents(inv.amount_cents)} · due ${inv.due_date ? formatDayLong(inv.due_date) : '—'}`,
      });
    }
    if (inv.paid_at) {
      entries.push({
        at: inv.paid_at.slice(0, 10),
        icon: 'payment',
        title: `Invoice #${inv.doc_number} paid`,
        detail: formatCents(inv.amount_cents),
      });
    }
  }
  for (const e of emails ?? []) {
    if (e.sent_at) {
      entries.push({ at: e.sent_at.slice(0, 10), icon: 'email', title: 'Chase email sent', detail: e.subject });
    }
    if (e.replied_at) {
      entries.push({ at: e.replied_at.slice(0, 10), icon: 'reply', title: 'Customer replied', detail: 'Sequence paused — reply is in your inbox.' });
    }
  }
  entries.sort((a, b) => b.at.localeCompare(a.at));

  const ICONS = {
    invoice: FileText,
    email: Mail,
    reply: MessageSquare,
    payment: CircleDollarSign,
  } as const;

  return (
    <div>
      <Link href="/invoices" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Invoices
      </Link>
      <PageHeader
        title={customerName}
        description={`Every invoice, reminder, reply, and payment with this customer in one thread. Outstanding: ${formatCents(outstanding)}.`}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <FadeIn index={0} className="lg:col-span-2">
          <div className="rounded-2xl border border-stroke bg-white p-6">
            <h2 className="mb-5 text-sm font-semibold">Timeline</h2>
            {entries.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-muted">No activity yet.</p>
            ) : (
              <ol className="relative space-y-6 before:absolute before:inset-y-1 before:left-[15px] before:w-px before:bg-stroke">
                {entries.map((e, i) => {
                  const Icon = ICONS[e.icon];
                  return (
                    <li key={i} className="relative flex gap-4 pl-0">
                      <span
                        className={cn(
                          'relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border',
                          e.icon === 'payment'
                            ? 'border-brand bg-brand-soft/60'
                            : 'border-stroke bg-white',
                        )}
                      >
                        <Icon className="h-3.5 w-3.5 text-ink-muted" />
                      </span>
                      <div className="min-w-0 pt-1">
                        <p className="text-sm font-medium">{e.title}</p>
                        <p className="mt-0.5 truncate text-xs text-ink-muted">{e.detail}</p>
                        <p className="mt-0.5 text-[11px] text-ink-muted/70">{formatDayLong(e.at)}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </FadeIn>

        <FadeIn index={1}>
          <div className="rounded-2xl border border-stroke bg-white p-6">
            <h2 className="mb-4 text-sm font-semibold">Invoices</h2>
            <ul className="divide-y divide-stroke/70">
              {(invoices ?? []).map((inv) => (
                <li key={inv.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <span className="money font-medium">#{inv.doc_number}</span>
                  <span className="money">{formatCents(inv.balance_cents)}</span>
                  <Badge
                    variant={
                      inv.status === 'paid'
                        ? 'brand'
                        : inv.due_date && inv.due_date < new Date().toISOString().slice(0, 10)
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {inv.status === 'paid' ? 'Paid' : inv.status === 'partially_paid' ? 'Partial' : 'Open'}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        </FadeIn>
      </div>
    </div>
  );
}
