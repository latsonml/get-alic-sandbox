import type { PlanId } from '@/lib/entitlements';

/**
 * Stripe Payment Links (test mode until Stripe activation). The webhook maps
 * the resulting Stripe customer to an org via client_reference_id, so links
 * must ALWAYS be built through paymentLinkFor() — never used raw.
 * Env vars are inlined at build time (NEXT_PUBLIC), safe for client use.
 */
const LINKS: Record<PlanId, string | undefined> = {
  starter: process.env.NEXT_PUBLIC_STRIPE_LINK_STARTER,
  pro: process.env.NEXT_PUBLIC_STRIPE_LINK_PRO,
  premium: process.env.NEXT_PUBLIC_STRIPE_LINK_PREMIUM,
};

export function paymentLinkFor(
  plan: PlanId,
  orgId: string,
  email?: string,
): string | null {
  const base = LINKS[plan];
  if (!base) return null;
  const url = new URL(base);
  url.searchParams.set('client_reference_id', orgId);
  if (email) url.searchParams.set('prefilled_email', email);
  return url.toString();
}
