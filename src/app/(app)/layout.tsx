import { Suspense } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOnboardingGate, getOrgContext } from '@/lib/data/context';
import { OnboardingOverlay } from '@/components/onboarding/onboarding-overlay';
import { DashboardSkeleton } from '@/components/onboarding/dashboard-skeleton';
import { PostHogOrgSync } from '@/components/analytics/posthog-org-sync';
import { Sidebar } from '@/components/shell/sidebar';
import { Topbar, type TopbarNotification } from '@/components/shell/topbar';

function statusChip(state: string, demoMode: boolean) {
  if (state === 'grace') return { label: 'Payment issue — update billing', tone: 'warning' as const };
  if (state === 'readonly') return { label: 'Read-only — payment required', tone: 'danger' as const };
  if (demoMode) return { label: 'Demo data', tone: 'demo' as const };
  return { label: 'Live · synced just now', tone: 'live' as const };
}

function Banner({ state, demoMode }: { state: string; demoMode: boolean }) {
  // Sample-data banner is keyed off the data mode (demo_mode), not the billing
  // plan — a free org on live data shows no banner. Dunning states take priority.
  if (demoMode && state !== 'grace' && state !== 'readonly') {
    return (
      <div className="border-b border-accent-pink/20 bg-accent-pink/8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <p className="text-sm text-ink">
            You&apos;re exploring <span className="font-medium">sample data</span> for a fictional
            business — everything here works exactly like the real thing.
          </p>
          <Link
            href="/settings/integrations"
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-ink underline-offset-4 hover:underline"
          >
            Connect your real accounts <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    );
  }
  if (state === 'grace') {
    return (
      <div className="border-b border-warning/25 bg-warning/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <p className="text-sm text-ink">
            Your last payment failed. Your account stays fully active during the grace period —
            please update your payment method.
          </p>
          <Link href="/settings" className="shrink-0 text-sm font-medium underline underline-offset-4">
            Update billing
          </Link>
        </div>
      </div>
    );
  }
  if (state === 'readonly') {
    return (
      <div className="border-b border-danger/25 bg-danger/8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <p className="text-sm text-ink">
            Your account is read-only and integrations are paused until payment is restored.
          </p>
          <Link href="/upgrade" className="shrink-0 text-sm font-medium underline underline-offset-4">
            Restore access
          </Link>
        </div>
      </div>
    );
  }
  return null;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const gate = await getOnboardingGate();

  if (!gate.onboardingComplete) {
    return (
      <Suspense fallback={<DashboardSkeleton />}>
        <PostHogOrgSync orgId={gate.orgId} orgName={gate.orgName} />
        <OnboardingOverlay
          user={gate.user}
          orgId={gate.orgId}
          orgName={gate.orgName}
          industry={gate.industry}
          initialStep={gate.initialStep}
          connected={gate.connected}
          integrationsEnabled={gate.integrationsEnabled}
        />
      </Suspense>
    );
  }

  const { user, org, entitlements } = await getOrgContext();

  const supabase = await createClient();
  const { data: notifications } = await supabase
    .from('notifications')
    .select('id, title, body, link, read_at, created_at')
    .eq('organization_id', org.id)
    .order('created_at', { ascending: false })
    .limit(8);

  return (
    <div className="min-h-screen bg-white lg:pl-60">
      <PostHogOrgSync orgId={org.id} orgName={org.name} />
      <Sidebar />
      <Topbar
        orgName={org.name}
        statusChip={statusChip(entitlements.state, org.demoMode)}
        userName={user.fullName}
        userEmail={user.email}
        notifications={(notifications ?? []) as TopbarNotification[]}
      />
      <Banner state={entitlements.state} demoMode={org.demoMode} />
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-10">{children}</main>
    </div>
  );
}
