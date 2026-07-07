'use client';

import Link from 'next/link';
import { Lock } from 'lucide-react';
import { relativeTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { PlaidConnectButton } from '@/components/integrations/plaid-connect-button';
import {
  AdpLogo,
  GmailLogo,
  PayPalLogo,
  PlaidLogo,
  QuickBooksLogo,
  SlackLogo,
  StripeLogo,
  XeroLogo,
} from '@/components/foundations/integration-logos';

export interface IntegrationStatus {
  status: string;
  last_synced_at: string | null;
}

const COMING_SOON: {
  name: string;
  description: string;
  Logo: React.ComponentType<{ className?: string }>;
}[] = [
  { name: 'Gmail', description: 'Send chase emails from your own inbox', Logo: GmailLogo },
  { name: 'Stripe', description: 'Payment links and payout tracking', Logo: StripeLogo },
  { name: 'PayPal', description: 'Accept PayPal payments on invoices', Logo: PayPalLogo },
  { name: 'Xero', description: 'Sync invoices and bills from Xero', Logo: XeroLogo },
  { name: 'ADP', description: 'Payroll data for sharper forecasts', Logo: AdpLogo },
  { name: 'Slack', description: 'Cash flow alerts in your channels', Logo: SlackLogo },
];

function IconSquare({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-offwhite">
      {children}
    </div>
  );
}

function Row({
  icon,
  name,
  description,
  action,
}: {
  icon: React.ReactNode;
  name: string;
  description: string;
  action: React.ReactNode;
}) {
  return (
    <li className="flex items-center justify-between gap-3 py-4">
      <div className="flex min-w-0 items-center gap-3">
        <IconSquare>{icon}</IconSquare>
        <div className="min-w-0">
          <p className="text-sm font-medium">{name}</p>
          <p className="truncate text-xs text-ink-muted">{description}</p>
        </div>
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  );
}

function ConnectedAction({ manageHref }: { manageHref: string }) {
  return (
    <span className="flex items-center gap-3">
      <span className="rounded-full border border-stroke px-2.5 py-0.5 text-xs text-ink-muted">
        Connected
      </span>
      <Link
        href={manageHref}
        className="text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline"
      >
        Manage
      </Link>
    </span>
  );
}

function LockedAction() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
      <Lock className="h-3.5 w-3.5" aria-hidden /> Unlocks with a plan
    </span>
  );
}

function ComingSoonBadge() {
  return (
    <span className="rounded-full border border-stroke px-2.5 py-0.5 text-xs text-ink-muted">
      Coming soon
    </span>
  );
}

export function IntegrationsPanel({
  plaid,
  quickbooks,
  integrationsEnabled,
  showSystemHealth,
}: {
  plaid: IntegrationStatus | null;
  quickbooks: IntegrationStatus | null;
  integrationsEnabled: boolean;
  showSystemHealth: boolean;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">
          Connect the tools your money already runs through.
        </p>
        {showSystemHealth && (
          <Link
            href="/settings/failures"
            className="shrink-0 text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline"
          >
            System health →
          </Link>
        )}
      </div>

      <ul className="mt-2 divide-y divide-stroke/70">
        <Row
          icon={<PlaidLogo className="h-4.5 w-4.5" />}
          name="Bank accounts (Plaid)"
          description={
            plaid?.status === 'connected'
              ? `Connected · synced ${relativeTime(plaid.last_synced_at ?? new Date().toISOString())}`
              : 'Live balances, transactions, forecasting'
          }
          action={
            plaid?.status === 'connected' ? (
              <ConnectedAction manageHref="/accounts" />
            ) : integrationsEnabled ? (
              <PlaidConnectButton
                integrationsEnabled
                variant="secondary"
                size="sm"
                label="Connect"
                showIcon={false}
              />
            ) : (
              <LockedAction />
            )
          }
        />
        <Row
          icon={<QuickBooksLogo className="h-5 w-5" />}
          name="QuickBooks Online"
          description={
            quickbooks?.status === 'connected'
              ? `Connected · synced ${relativeTime(quickbooks.last_synced_at ?? new Date().toISOString())}`
              : quickbooks?.status === 'reauth_required'
                ? 'Needs to be reconnected'
                : 'Invoices, bills, chase sequences'
          }
          action={
            quickbooks?.status === 'connected' ? (
              <ConnectedAction manageHref="/invoices" />
            ) : integrationsEnabled ? (
              <a
                href="/api/qbo/connect"
                className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }))}
              >
                {quickbooks?.status === 'reauth_required' ? 'Reconnect' : 'Connect'}
              </a>
            ) : (
              <LockedAction />
            )
          }
        />
        {COMING_SOON.map(({ name, description, Logo }) => (
          <Row
            key={name}
            icon={<Logo className="h-4.5 w-4.5" />}
            name={name}
            description={description}
            action={<ComingSoonBadge />}
          />
        ))}
      </ul>
    </div>
  );
}
