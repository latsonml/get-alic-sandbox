'use client';

import { PlaidConnectButton } from '@/components/integrations/plaid-connect-button';
import { QboConnectButton } from '@/components/integrations/qbo-connect-button';
import { PlaidLogo, QuickBooksLogo } from '@/components/foundations/integration-logos';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface StepConnectProps {
  headingId: string;
  integrationsEnabled: boolean;
  connected: { plaid: boolean; quickbooks: boolean };
  onFinish: (skipped: boolean) => void;
  loading?: boolean;
}

export function StepConnect({
  headingId,
  integrationsEnabled,
  connected,
  onFinish,
  loading = false,
}: StepConnectProps) {
  return (
    <div className="space-y-5">
      <div>
        <h2
          id={headingId}
          tabIndex={-1}
          className="font-display text-2xl tracking-tight text-ink outline-none"
        >
          Connect your accounts
        </h2>
        <p className="mt-2 text-sm text-ink-muted">
          Link your bank to replace the sample data behind this window with your real cash position.
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stroke px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-offwhite">
              <PlaidLogo className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">Business bank account</p>
              <p className="text-xs text-ink-muted">Secure connection via Plaid</p>
            </div>
          </div>
          {connected.plaid ? (
            <span className="text-xs font-medium text-brand">Connected</span>
          ) : (
            <PlaidConnectButton
              integrationsEnabled={integrationsEnabled}
              variant="secondary"
              label="Connect"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stroke px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-offwhite">
              <QuickBooksLogo className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">Accounting software</p>
              <p className="text-xs text-ink-muted">Sync invoices from QuickBooks</p>
            </div>
          </div>
          {connected.quickbooks ? (
            <span className="text-xs font-medium text-brand">Connected</span>
          ) : (
            <QboConnectButton
              integrationsEnabled={integrationsEnabled}
              variant="secondary"
              label="Connect"
            />
          )}
        </div>
      </div>

      <Button
        type="button"
        variant="brand"
        size="lg"
        className="w-full rounded-full font-mono"
        disabled={loading}
        onClick={() => onFinish(false)}
      >
        Go to my dashboard
      </Button>

      <button
        type="button"
        disabled={loading}
        onClick={() => onFinish(true)}
        className={cn(
          'mx-auto block w-full text-center text-sm text-ink-muted underline-offset-4 hover:underline',
          loading && 'pointer-events-none opacity-50',
        )}
      >
        Skip for now — explore with sample data
      </button>
    </div>
  );
}
