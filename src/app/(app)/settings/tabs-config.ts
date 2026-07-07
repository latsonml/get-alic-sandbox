export const SETTINGS_TABS = [
  { id: 'organization', label: 'Organization' },
  { id: 'team', label: 'Team' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'billing', label: 'Billing' },
] as const;

export type SettingsTabId = (typeof SETTINGS_TABS)[number]['id'];
