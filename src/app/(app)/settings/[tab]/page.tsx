import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { PLANS } from '../../../../../supabase/functions/_shared/plans.ts';
import { SettingsView } from '../settings-view';
import { SETTINGS_TABS, type SettingsTabId } from '../tabs-config';

export const metadata = { title: 'Settings' };

export default async function SettingsTabPage({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  const { tab } = await params;
  if (!SETTINGS_TABS.some((t) => t.id === tab)) notFound();

  const { org, entitlements, user, role } = await getOrgContext();
  const supabase = await createClient();

  const [{ data: members }, { data: integrations }] = await Promise.all([
    supabase
      .from('organization_members')
      .select('id, role, user_id')
      .eq('organization_id', org.id),
    supabase
      .from('integrations')
      .select('provider, status, last_synced_at')
      .eq('organization_id', org.id),
  ]);

  const { data: memberProfiles } = await supabase
    .from('profiles')
    .select('id, full_name, email')
    .in('id', (members ?? []).map((m) => m.user_id));
  const profileById = new Map((memberProfiles ?? []).map((p) => [p.id, p]));

  const { data: orgRow } = await supabase
    .from('organizations')
    .select('name, legal_name, timezone, address_line1, city, state, postal_code, phone')
    .eq('id', org.id)
    .single();

  const integrationFor = (provider: string) =>
    (integrations ?? []).find((i) => i.provider === provider);

  const planLabel =
    entitlements.plan === 'demo' ? 'Demo Mode' : PLANS[entitlements.plan].name;

  return (
    <SettingsView
      initialTab={tab as SettingsTabId}
      canManage={role !== 'member'}
      orgId={org.id}
      orgValues={{
        name: orgRow?.name ?? org.name,
        legal_name: orgRow?.legal_name ?? null,
        timezone: orgRow?.timezone ?? org.timezone,
        address_line1: orgRow?.address_line1 ?? null,
        city: orgRow?.city ?? null,
        state: orgRow?.state ?? null,
        postal_code: orgRow?.postal_code ?? null,
        phone: orgRow?.phone ?? null,
      }}
      members={(members ?? []).map((m) => {
        const profile = profileById.get(m.user_id) ?? null;
        return {
          membershipId: m.id,
          userId: m.user_id,
          name: profile?.full_name ?? '',
          email: profile?.email ?? '',
          role: m.role,
          isSelf: m.user_id === user.id,
        };
      })}
      integrations={{
        plaid: integrationFor('plaid') ?? null,
        quickbooks: integrationFor('quickbooks') ?? null,
      }}
      integrationsEnabled={entitlements.integrationsEnabled}
      plan={entitlements.plan}
      planLabel={planLabel}
    />
  );
}
