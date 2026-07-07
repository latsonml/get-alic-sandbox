import { Landmark } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { relativeTime } from '@/lib/format';
import { FadeIn } from '@/components/motion/fade-in';
import { AnimatedMoney } from '@/components/motion/animated-money';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { PlaidConnectButton } from '@/components/integrations/plaid-connect-button';
import { SyncNowButton } from '@/components/integrations/sync-now-button';
import { TransactionsLive, type TxnRow } from '@/components/transactions/transactions-live';
import { ExportButton } from '@/components/export-button';

export const metadata = { title: 'Accounts' };

export default async function AccountsPage() {
  const { org, entitlements } = await getOrgContext();
  const supabase = await createClient();

  const [{ data: accounts }, { data: txns }, { data: plaidIntegrations }] = await Promise.all([
    supabase
      .from('bank_accounts')
      .select('id, name, official_name, mask, account_subtype, current_balance_cents, is_demo')
      .eq('organization_id', org.id)
      .eq('is_active', true)
      .order('current_balance_cents', { ascending: false }),
    supabase
      .from('bank_transactions')
      .select('id, txn_date, name, merchant_name, heron_category, amount_cents, bank_account_id, pending')
      .eq('organization_id', org.id)
      .eq('removed', false)
      .order('txn_date', { ascending: false })
      .limit(50),
    supabase
      .from('integrations')
      .select('id, status, last_synced_at')
      .eq('organization_id', org.id)
      .eq('provider', 'plaid'),
  ]);

  const connected = (plaidIntegrations ?? []).filter((i) => i.status === 'connected');
  const lastSynced = connected
    .map((i) => i.last_synced_at)
    .filter(Boolean)
    .sort()
    .pop();

  if (!accounts?.length) {
    return (
      <div>
        <PageHeader
          title="Accounts"
          description="Connect checking, savings, and credit accounts — transactions and balances stream in automatically."
        />
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stroke bg-white px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft/50">
            <Landmark className="h-6 w-6 text-ink" aria-hidden />
          </div>
          <h3 className="mt-4 text-base font-semibold">No accounts connected</h3>
          <p className="mt-1.5 max-w-sm text-sm text-ink-muted">
            Alic builds your live cash position and forecast from real transactions, refreshed the
            moment your bank posts them.
          </p>
          <div className="mt-6">
            <PlaidConnectButton integrationsEnabled={entitlements.integrationsEnabled} />
          </div>
        </div>
      </div>
    );
  }

  const accountNames = Object.fromEntries((accounts ?? []).map((a) => [a.id, a.name]));

  return (
    <div>
      <PageHeader
        title="Accounts"
        description="Balances and transactions across every connected account, enriched with categories and recurring detection."
        action={
          <div className="flex items-center gap-2">
            <ExportButton kind="transactions" />
            {connected.length > 0 && <SyncNowButton />}
            <PlaidConnectButton
              integrationsEnabled={entitlements.integrationsEnabled}
              variant="secondary"
              label={connected.length ? 'Add another bank' : 'Connect bank account'}
            />
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {accounts.map((a, i) => (
          <FadeIn key={a.id} index={i}>
            <div className="rounded-2xl border border-stroke bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-ink/[0.04]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">{a.name}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {a.account_subtype ?? 'account'} ··{a.mask}
                  </p>
                </div>
                {a.is_demo ? (
                  <Badge variant="demo">Demo</Badge>
                ) : (
                  <Badge variant="brand">
                    {lastSynced ? `Live · synced ${relativeTime(lastSynced)}` : 'Live'}
                  </Badge>
                )}
              </div>
              <AnimatedMoney
                cents={a.current_balance_cents ?? 0}
                className="mt-4 block text-2xl font-semibold tracking-tight"
              />
            </div>
          </FadeIn>
        ))}
      </div>

      <FadeIn index={3}>
        <div className="mt-8 rounded-2xl border border-stroke bg-white p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent transactions</h2>
            <p className="text-xs text-ink-muted">Updates live — no refresh needed</p>
          </div>
          <TransactionsLive
            orgId={org.id}
            initial={(txns ?? []) as TxnRow[]}
            accountNames={accountNames}
          />
        </div>
      </FadeIn>
    </div>
  );
}
