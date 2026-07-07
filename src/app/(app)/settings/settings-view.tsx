'use client';

import { useCallback, useState } from 'react';
import { usePathname } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { SettingsTabBar } from './settings-tabs';
import { SETTINGS_TABS, type SettingsTabId } from './tabs-config';
import { OrgPanel, type OrgValues } from './panels/org-panel';
import { TeamPanel, type TeamMember } from './panels/team-panel';
import { IntegrationsPanel, type IntegrationStatus } from './panels/integrations-panel';
import { BillingPanel } from './panels/billing-panel';

/**
 * Tabbed settings shell. All panels stay mounted so unsaved form state
 * survives tab switches; the URL is kept in sync with shallow pushState so
 * deep links, refresh, and back/forward all land on the right tab.
 */
export function SettingsView({
  initialTab,
  canManage,
  orgId,
  orgValues,
  members,
  integrations,
  integrationsEnabled,
  plan,
  planLabel,
}: {
  initialTab: SettingsTabId;
  canManage: boolean;
  orgId: string;
  orgValues: OrgValues;
  members: TeamMember[];
  integrations: { plaid: IntegrationStatus | null; quickbooks: IntegrationStatus | null };
  integrationsEnabled: boolean;
  plan: string;
  planLabel: string;
}) {
  const pathname = usePathname();
  const fromPath = pathname.split('/')[2] as SettingsTabId | undefined;
  const active: SettingsTabId = SETTINGS_TABS.some((t) => t.id === fromPath)
    ? (fromPath as SettingsTabId)
    : initialTab;

  const [dirty, setDirty] = useState<Partial<Record<SettingsTabId, boolean>>>({});

  const setOrgDirty = useCallback(
    (d: boolean) => setDirty((prev) => (prev.organization === d ? prev : { ...prev, organization: d })),
    [],
  );
  const setTeamDirty = useCallback(
    (d: boolean) => setDirty((prev) => (prev.team === d ? prev : { ...prev, team: d })),
    [],
  );

  function select(id: SettingsTabId) {
    if (id === active) return;
    window.history.pushState(null, '', `/settings/${id}`);
  }

  const panelProps = (id: SettingsTabId) => ({
    role: 'tabpanel' as const,
    id: `panel-${id}`,
    'aria-labelledby': `tab-${id}`,
    hidden: active !== id,
    className: 'max-w-[640px]',
  });

  return (
    <div>
      <PageHeader title="Settings" description="Your organization, team, integrations, and billing." />

      <SettingsTabBar active={active} dirty={dirty} onSelect={select} />

      <div {...panelProps('organization')}>
        <OrgPanel orgId={orgId} values={orgValues} canEdit={canManage} onDirtyChange={setOrgDirty} />
      </div>

      <div {...panelProps('team')}>
        <TeamPanel members={members} canManage={canManage} onDirtyChange={setTeamDirty} />
      </div>

      <div {...panelProps('integrations')}>
        <IntegrationsPanel
          plaid={integrations.plaid}
          quickbooks={integrations.quickbooks}
          integrationsEnabled={integrationsEnabled}
          showSystemHealth={canManage}
        />
      </div>

      <div {...panelProps('billing')}>
        <BillingPanel plan={plan} planLabel={planLabel} />
      </div>
    </div>
  );
}
