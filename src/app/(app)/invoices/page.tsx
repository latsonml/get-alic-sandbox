import Link from 'next/link';
import { FileText, Settings2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { relativeTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FadeIn } from '@/components/motion/fade-in';
import { AnimatedMoney } from '@/components/motion/animated-money';
import { PageHeader } from '@/components/page-header';
import { buttonVariants } from '@/components/ui/button';
import { QboConnectButton } from '@/components/integrations/qbo-connect-button';
import { QboSyncButton } from '@/components/integrations/qbo-sync-button';
import { InvoicesTable, type EnrollmentRow, type InvoiceRow } from './invoices-table';
import { ExportButton } from '@/components/export-button';

export const metadata = { title: 'Invoices' };

export default async function InvoicesPage() {
  const { org, entitlements } = await getOrgContext();
  const supabase = await createClient();

  const [{ data: invoices }, { data: enrollments }, { data: qboIntegration }] = await Promise.all([
    supabase
      .from('invoices')
      .select('id, doc_number, customer_ref, customer_name, issue_date, due_date, amount_cents, balance_cents, status')
      .eq('organization_id', org.id)
      .order('due_date', { ascending: true }),
    supabase
      .from('chase_enrollments')
      .select('id, invoice_id, status, current_step, next_send_at')
      .eq('organization_id', org.id)
      .not('invoice_id', 'is', null),
    supabase
      .from('integrations')
      .select('status, last_synced_at')
      .eq('organization_id', org.id)
      .eq('provider', 'quickbooks')
      .maybeSingle(),
  ]);

  const qboConnected = qboIntegration?.status === 'connected';

  if (!invoices?.length) {
    return (
      <div>
        <PageHeader
          title="Invoices"
          description="Sync your receivables from QuickBooks and chase them automatically with polite, escalating reminders."
        />
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stroke bg-white px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft/50">
            <FileText className="h-6 w-6 text-ink" aria-hidden />
          </div>
          <h3 className="mt-4 text-base font-semibold">Connect QuickBooks to see your invoices</h3>
          <p className="mt-1.5 max-w-sm text-sm text-ink-muted">
            Open invoices sync automatically, chase sequences pause the moment a customer pays, and
            every reply lands in your own inbox.
          </p>
          <div className="mt-6">
            <QboConnectButton integrationsEnabled={entitlements.integrationsEnabled} />
          </div>
        </div>
      </div>
    );
  }

  // latest enrollment per invoice
  const enrollmentByInvoice: Record<string, EnrollmentRow> = {};
  for (const e of enrollments ?? []) {
    if (e.invoice_id && !enrollmentByInvoice[e.invoice_id]) {
      enrollmentByInvoice[e.invoice_id] = e;
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const open = invoices.filter((i) => i.status === 'open' || i.status === 'partially_paid');
  const outstanding = open.reduce((s, i) => s + i.balance_cents, 0);
  const overdueRows = open.filter((i) => i.due_date && i.due_date < today);
  const overdue = overdueRows.reduce((s, i) => s + i.balance_cents, 0);
  const activeChases = (enrollments ?? []).filter((e) => e.status === 'active').length;

  return (
    <div>
      <PageHeader
        title="Invoices"
        description="Receivables synced from QuickBooks. Sequences send escalating reminders and stop the moment a customer pays or replies — replies go straight to your inbox."
        action={
          <div className="flex items-center gap-2">
            <ExportButton kind="invoices" />
            {qboConnected ? (
              <>
                <span className="hidden text-xs text-ink-muted sm:inline">
                  {qboIntegration?.last_synced_at
                    ? `Synced ${relativeTime(qboIntegration.last_synced_at)}`
                    : ''}
                </span>
                <QboSyncButton />
              </>
            ) : (
              <QboConnectButton integrationsEnabled={entitlements.integrationsEnabled} />
            )}
            <Link
              href="/invoices/sequences"
              className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }))}
            >
              <Settings2 className="h-3.5 w-3.5" /> Sequences
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-3 gap-4 lg:max-w-xl">
        {[
          { label: 'Outstanding', cents: outstanding, tone: '' },
          { label: `Overdue (${overdueRows.length})`, cents: overdue, tone: overdue > 0 ? 'text-danger' : '' },
          { label: 'Active chases', value: String(activeChases) },
        ].map((s, i) => (
          <FadeIn key={s.label} index={i}>
            <div className="rounded-2xl border border-stroke bg-white p-5">
              <p className="text-xs text-ink-muted">{s.label}</p>
              {s.cents !== undefined ? (
                <AnimatedMoney cents={s.cents} showCents={false} className={cn('mt-1 block text-2xl font-semibold tracking-tight', s.tone)} />
              ) : (
                <p className="money mt-1 text-2xl font-semibold tracking-tight">{s.value}</p>
              )}
            </div>
          </FadeIn>
        ))}
      </div>

      {!entitlements.arChase && (
        <FadeIn index={3}>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-brand-soft/25 px-5 py-4">
            <p className="text-sm text-ink">
              <span className="font-medium">Chasing is a paid feature.</span> Turn it on to send
              polite, escalating reminders automatically and get paid faster.
            </p>
            <Link
              href="/upgrade"
              className={cn(buttonVariants({ variant: 'brand', size: 'sm' }), 'font-mono')}
            >
              See plans
            </Link>
          </div>
        </FadeIn>
      )}

      <FadeIn index={4}>
        <div className="mt-6 rounded-2xl border border-stroke bg-white p-6">
          <InvoicesTable
            invoices={invoices as InvoiceRow[]}
            enrollments={enrollmentByInvoice}
            readOnly={entitlements.readOnly}
            arChaseEnabled={entitlements.arChase}
          />
        </div>
      </FadeIn>
    </div>
  );
}
