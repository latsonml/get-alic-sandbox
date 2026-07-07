import { Receipt } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { FadeIn } from '@/components/motion/fade-in';
import { AnimatedMoney } from '@/components/motion/animated-money';
import { PageHeader } from '@/components/page-header';
import { EmptyState } from '@/components/empty-state';
import { BillsTable, type BillRow } from './bills-table';

export const metadata = { title: 'Bills' };

export default async function BillsPage() {
  const { org, entitlements } = await getOrgContext();
  const supabase = await createClient();

  const { data: bills } = await supabase
    .from('bills')
    .select('id, doc_number, vendor_name, vendor_email, due_date, planned_payment_date, amount_cents, balance_cents, status')
    .eq('organization_id', org.id)
    .order('due_date', { ascending: true });

  if (!bills?.length) {
    return (
      <EmptyState
        icon={Receipt}
        title="Connect QuickBooks to see your bills"
        body="Plan outgoing payments deliberately — and let vendors know when to expect them — instead of paying everything the day it arrives."
        ctaLabel="Get set up"
        ctaHref="/upgrade"
      />
    );
  }

  const open = bills.filter((b) => b.status === 'open' || b.status === 'partially_paid');
  const totalDue = open.reduce((s, b) => s + b.balance_cents, 0);

  return (
    <div>
      <PageHeader
        title="Bills"
        description="Your payables, with planned payment dates so outflows land when you want them — A/P push notices tell vendors what to expect."
      />

      <FadeIn index={0}>
        <div className="max-w-56 rounded-2xl border border-stroke bg-white p-5">
          <p className="text-xs text-ink-muted">Open payables ({open.length})</p>
          <AnimatedMoney cents={totalDue} showCents={false} className="mt-1 block text-2xl font-semibold tracking-tight" />
        </div>
      </FadeIn>

      <FadeIn index={1}>
        <div className="mt-6 rounded-2xl border border-stroke bg-white p-6">
          <BillsTable
            bills={bills as BillRow[]}
            actionsDisabled={entitlements.readOnly || !entitlements.apPush}
          />
        </div>
      </FadeIn>
    </div>
  );
}
