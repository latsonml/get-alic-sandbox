/**
 * Stripe webhook — https://<project>.supabase.co/functions/v1/stripe-webhook
 *
 * Subscribed events:
 *   checkout.session.completed
 *   customer.subscription.created / updated / deleted
 *   invoice.payment_failed / invoice.payment_succeeded
 *
 * Responsibilities:
 *   1. Verify the Stripe signature (manual HMAC — no Stripe SDK needed).
 *   2. Idempotency + audit via stripe_webhook_events (PK = event id).
 *   3. Keep the subscriptions table as the source of truth for billing state.
 *   4. Recompute + persist entitlements after every billing change (the
 *      shared resolver — the same module the app uses).
 *   5. Out-of-order tolerance: subscription events arriving before the
 *      checkout session that maps customer → org wait unprocessed and are
 *      replayed once the mapping exists.
 *
 * Checkout flow context: plans are sold through Stripe Payment Links with
 * ?client_reference_id=<orgId> appended by the app, which is how
 * checkout.session.completed ties a Stripe customer to an organization.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  DUNNING_GRACE_DAYS,
  entitlementsToRow,
  resolveEntitlements,
  type PlanId,
  type SubscriptionState,
  type SubscriptionStatus,
} from '../_shared/entitlements.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const WEBHOOK_SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '';
const SIGNATURE_TOLERANCE_SECONDS = 300;

// ── Signature verification ───────────────────────────────────────────────────

async function verifyStripeSignature(rawBody: string, header: string | null): Promise<boolean> {
  if (!header || !WEBHOOK_SECRET) return false;
  const parts = new Map(
    header.split(',').map((kv) => {
      const [k, ...rest] = kv.split('=');
      return [k.trim(), rest.join('=')] as const;
    }),
  );
  const timestamp = parts.get('t');
  const signature = parts.get('v1');
  if (!timestamp || !signature) return false;

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > SIGNATURE_TOLERANCE_SECONDS) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${timestamp}.${rawBody}`),
  );
  const expected = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return diff === 0;
}

// ── Plan mapping ─────────────────────────────────────────────────────────────
// Payment-link price IDs aren't configured in env, so map by amount (the one
// stable, observable attribute across checkout sessions and subscriptions).

const AMOUNT_TO_PLAN: Record<number, { plan: PlanId; interval: 'month' | 'year' }> = {
  4900: { plan: 'starter', interval: 'month' },
  49000: { plan: 'starter', interval: 'year' },
  14900: { plan: 'pro', interval: 'month' },
  149000: { plan: 'pro', interval: 'year' },
  24900: { plan: 'premium', interval: 'month' },
  249000: { plan: 'premium', interval: 'year' },
};

type StripeStatus =
  | 'active' | 'trialing' | 'past_due' | 'unpaid' | 'canceled'
  | 'incomplete' | 'incomplete_expired' | 'paused';

function mapStatus(s: StripeStatus): SubscriptionStatus {
  return s === 'trialing' ? 'active' : s;
}

// ── Entitlements recompute (shared resolver) ────────────────────────────────

async function recomputeEntitlements(orgId: string) {
  const { data: sub } = await admin
    .from('subscriptions')
    .select(
      'plan, status, current_period_end, cancel_at_period_end, payment_failed_at, grace_period_ends_at',
    )
    .eq('organization_id', orgId)
    .maybeSingle();

  const state: SubscriptionState | null = sub
    ? {
        plan: sub.plan,
        status: sub.status,
        currentPeriodEnd: sub.current_period_end,
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        paymentFailedAt: sub.payment_failed_at,
        gracePeriodEndsAt: sub.grace_period_ends_at,
      }
    : null;

  const row = entitlementsToRow(resolveEntitlements(state));
  await admin.from('entitlements').upsert(
    {
      organization_id: orgId,
      plan: row.plan,
      state: row.state,
      features: row.features,
      computed_at: new Date().toISOString(),
    },
    { onConflict: 'organization_id' },
  );
}

async function orgIdForCustomer(customerId: string): Promise<string | null> {
  const { data } = await admin
    .from('subscriptions')
    .select('organization_id')
    .eq('stripe_customer_id', customerId)
    .maybeSingle();
  return data?.organization_id ?? null;
}

// ── Event handlers ───────────────────────────────────────────────────────────
// Returns true when the event was fully handled (→ mark processed); false when
// it must wait for the customer → org mapping (→ leave for replay).
// allowReplay is false while replaying so a replayed checkout event can never
// re-enter the replay loop (the current event is also excluded by id — it sits
// unprocessed in stripe_webhook_events while being handled).

async function handleEvent(
  // deno-lint-ignore no-explicit-any
  event: any,
  opts: { allowReplay: boolean },
): Promise<{ done: boolean; note?: string }> {
  const obj = event.data?.object ?? {};

  switch (event.type) {
    case 'checkout.session.completed': {
      if (obj.mode !== 'subscription') return { done: true, note: 'non-subscription session' };
      const orgId: string | null = obj.client_reference_id;
      const customerId: string | null =
        typeof obj.customer === 'string' ? obj.customer : obj.customer?.id;
      if (!orgId) {
        // A payment link opened without ?client_reference_id — cannot map.
        await admin.from('job_runs').insert({
          job_name: 'stripe-webhook',
          status: 'failed',
          payload: { event_id: event.id, customer: customerId },
          error: 'checkout.session.completed without client_reference_id — cannot map to org',
          finished_at: new Date().toISOString(),
        });
        return { done: true, note: 'missing client_reference_id' };
      }

      const mapped = obj.amount_total != null ? AMOUNT_TO_PLAN[obj.amount_total] : undefined;
      await admin.from('subscriptions').upsert(
        {
          organization_id: orgId,
          stripe_customer_id: customerId,
          stripe_subscription_id:
            typeof obj.subscription === 'string' ? obj.subscription : obj.subscription?.id,
          ...(mapped ? { plan: mapped.plan, billing_interval: mapped.interval } : {}),
          status: 'active',
          payment_failed_at: null,
          grace_period_ends_at: null,
        },
        { onConflict: 'organization_id' },
      );
      await recomputeEntitlements(orgId);
      if (opts.allowReplay && customerId) {
        await replayPendingEvents(customerId, event.id);
      }
      return { done: true };
    }

    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const customerId: string =
        typeof obj.customer === 'string' ? obj.customer : obj.customer?.id;
      const orgId = await orgIdForCustomer(customerId);
      if (!orgId) return { done: false, note: 'customer not yet mapped to an org' };

      const item = obj.items?.data?.[0];
      const amount: number | undefined = item?.price?.unit_amount ?? undefined;
      const mapped = amount != null ? AMOUNT_TO_PLAN[amount] : undefined;
      const periodEndSeconds: number | undefined =
        obj.current_period_end ?? item?.current_period_end;

      await admin
        .from('subscriptions')
        .update({
          stripe_subscription_id: obj.id,
          status: mapStatus(obj.status as StripeStatus),
          ...(mapped
            ? { plan: mapped.plan, billing_interval: mapped.interval }
            : {}),
          current_period_end: periodEndSeconds
            ? new Date(periodEndSeconds * 1000).toISOString()
            : null,
          cancel_at_period_end: Boolean(obj.cancel_at_period_end),
          raw: obj,
        })
        .eq('organization_id', orgId);
      await recomputeEntitlements(orgId);
      return { done: true, note: mapped ? undefined : `unmapped amount ${amount}` };
    }

    case 'customer.subscription.deleted': {
      const customerId: string =
        typeof obj.customer === 'string' ? obj.customer : obj.customer?.id;
      const orgId = await orgIdForCustomer(customerId);
      if (!orgId) return { done: false, note: 'customer not yet mapped to an org' };

      await admin
        .from('subscriptions')
        .update({ status: 'canceled', cancel_at_period_end: false, raw: obj })
        .eq('organization_id', orgId);
      await recomputeEntitlements(orgId);
      return { done: true };
    }

    case 'invoice.payment_failed': {
      const customerId: string =
        typeof obj.customer === 'string' ? obj.customer : obj.customer?.id;
      const orgId = await orgIdForCustomer(customerId);
      if (!orgId) return { done: false, note: 'customer not yet mapped to an org' };

      const { data: sub } = await admin
        .from('subscriptions')
        .select('payment_failed_at')
        .eq('organization_id', orgId)
        .maybeSingle();

      const now = new Date();
      const graceEnd = new Date(now);
      graceEnd.setUTCDate(graceEnd.getUTCDate() + DUNNING_GRACE_DAYS);

      await admin
        .from('subscriptions')
        .update({
          status: 'past_due',
          // keep the original failure timestamp if dunning is already running
          ...(sub?.payment_failed_at
            ? {}
            : {
                payment_failed_at: now.toISOString(),
                grace_period_ends_at: graceEnd.toISOString(),
              }),
        })
        .eq('organization_id', orgId);
      await recomputeEntitlements(orgId);
      await admin.from('notifications').insert({
        organization_id: orgId,
        notif_type: 'payment_failed',
        title: 'Payment failed',
        body: 'Your subscription payment didn’t go through. Everything stays active during the grace period — please update your payment method.',
        link: '/settings',
      });
      return { done: true };
    }

    case 'invoice.payment_succeeded': {
      const customerId: string =
        typeof obj.customer === 'string' ? obj.customer : obj.customer?.id;
      const orgId = await orgIdForCustomer(customerId);
      if (!orgId) return { done: false, note: 'customer not yet mapped to an org' };

      await admin
        .from('subscriptions')
        .update({
          status: 'active',
          payment_failed_at: null,
          grace_period_ends_at: null,
        })
        .eq('organization_id', orgId)
        .in('status', ['past_due', 'unpaid', 'active']);
      await recomputeEntitlements(orgId);
      return { done: true };
    }

    default:
      return { done: true, note: `ignored event type ${event.type}` };
  }
}

async function replayPendingEvents(customerId: string, excludeEventId: string) {
  const { data: pending } = await admin
    .from('stripe_webhook_events')
    .select('id, payload')
    .eq('customer_id', customerId)
    .eq('processed', false)
    .neq('id', excludeEventId)
    .order('created_at', { ascending: true });

  for (const row of pending ?? []) {
    try {
      const result = await handleEvent(row.payload, { allowReplay: false });
      if (result.done) {
        await admin
          .from('stripe_webhook_events')
          .update({
            processed: true,
            processed_at: new Date().toISOString(),
            error: result.note ?? null,
          })
          .eq('id', row.id);
      }
    } catch (err) {
      await admin
        .from('stripe_webhook_events')
        .update({ error: String(err) })
        .eq('id', row.id);
    }
  }
}

// ── HTTP entrypoint ──────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('method not allowed', { status: 405 });
  }

  const rawBody = await req.text();
  const valid = await verifyStripeSignature(rawBody, req.headers.get('stripe-signature'));
  if (!valid) {
    return new Response('invalid signature', { status: 400 });
  }

  // deno-lint-ignore no-explicit-any
  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response('invalid payload', { status: 400 });
  }
  if (!event?.id || !event?.type) {
    return new Response('invalid event', { status: 400 });
  }

  const customerId =
    typeof event.data?.object?.customer === 'string'
      ? event.data.object.customer
      : (event.data?.object?.customer?.id ?? null);

  // Idempotency: first writer wins; an already-processed event is a no-op.
  const { error: insertError } = await admin.from('stripe_webhook_events').insert({
    id: event.id,
    event_type: event.type,
    customer_id: customerId,
    payload: event,
  });
  if (insertError) {
    const { data: existing } = await admin
      .from('stripe_webhook_events')
      .select('processed')
      .eq('id', event.id)
      .maybeSingle();
    if (existing?.processed) {
      return Response.json({ received: true, duplicate: true });
    }
  }

  try {
    const result = await handleEvent(event, { allowReplay: true });
    if (result.done) {
      await admin
        .from('stripe_webhook_events')
        .update({
          processed: true,
          processed_at: new Date().toISOString(),
          error: result.note ?? null,
        })
        .eq('id', event.id);
    }
    // Not-done events stay unprocessed for replay once the mapping arrives —
    // still 200 so Stripe doesn't hammer retries for expected ordering gaps.
    return Response.json({ received: true, deferred: !result.done });
  } catch (err) {
    await admin
      .from('stripe_webhook_events')
      .update({ error: String(err) })
      .eq('id', event.id);
    await admin.from('job_runs').insert({
      job_name: 'stripe-webhook',
      status: 'failed',
      payload: { event_id: event.id, event_type: event.type },
      error: String(err),
      finished_at: new Date().toISOString(),
    });
    return new Response('handler error', { status: 500 }); // Stripe will retry
  }
});
