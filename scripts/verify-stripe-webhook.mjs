/**
 * Live test of the deployed stripe-webhook Edge Function using synthetic
 * events signed with the real webhook secret. Creates a throwaway org,
 * exercises the full billing lifecycle, and cleans up.
 *
 * Run: node --env-file=.env.local scripts/verify-stripe-webhook.mjs
 */
import { createClient } from '@supabase/supabase-js';
import { createHmac, randomUUID } from 'node:crypto';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});
const endpoint = `${url}/functions/v1/stripe-webhook`;
const secret = process.env.STRIPE_WEBHOOK_SECRET;

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${label}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
}

function sign(body) {
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

async function send(event, { badSignature = false } = {}) {
  const body = JSON.stringify(event);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': badSignature ? 't=1,v1=deadbeef' : sign(body),
    },
    body,
  });
  return res;
}

function evt(type, object) {
  return {
    id: `evt_test_${randomUUID().replaceAll('-', '')}`,
    object: 'event',
    type,
    created: Math.floor(Date.now() / 1000),
    data: { object },
  };
}

async function subRow(orgId) {
  const { data } = await admin.from('subscriptions').select('*').eq('organization_id', orgId).maybeSingle();
  return data;
}
async function entRow(orgId) {
  const { data } = await admin.from('entitlements').select('*').eq('organization_id', orgId).maybeSingle();
  return data;
}

const stamp = Date.now();
const users = [];
async function makeOrg(n) {
  const email = `stripe-test-${stamp}-${n}@example.com`;
  const { data: u } = await admin.auth.admin.createUser({
    email, password: `Test-${stamp}!`, email_confirm: true,
  });
  users.push(u.user);
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  await client.auth.signInWithPassword({ email, password: `Test-${stamp}!` });
  const { data: org } = await client.rpc('create_organization', { p_name: `Stripe Test ${n}` });
  return org;
}

try {
  const org = await makeOrg(1);
  const cus = `cus_test_${stamp}`;
  const sub = `sub_test_${stamp}`;

  // 1. signature enforcement
  const bad = await send(evt('checkout.session.completed', {}), { badSignature: true });
  check('rejects invalid signature with 400', bad.status === 400, `got ${bad.status}`);

  // 2. checkout.session.completed → pro subscription + entitlements
  const checkout = evt('checkout.session.completed', {
    id: `cs_test_${stamp}`, mode: 'subscription', amount_total: 14900,
    client_reference_id: org.id, customer: cus, subscription: sub,
  });
  const r2 = await send(checkout);
  check('accepts signed checkout.session.completed', r2.status === 200, `got ${r2.status}`);
  let s = await subRow(org.id);
  let e = await entRow(org.id);
  check('subscription row: plan=pro, active', s?.plan === 'pro' && s?.status === 'active');
  check('customer + subscription ids stored', s?.stripe_customer_id === cus && s?.stripe_subscription_id === sub);
  check('entitlements recomputed → pro/active', e?.plan === 'pro' && e?.state === 'active');
  check('entitlements unlock integrations', e?.features?.integrationsEnabled === true);

  // 3. duplicate delivery is a no-op
  const r3 = await send(checkout);
  const dup = await r3.json();
  check('duplicate event acknowledged as duplicate', dup.duplicate === true);

  // 4. subscription.updated upgrades to premium (annual)
  const r4 = await send(evt('customer.subscription.updated', {
    id: sub, customer: cus, status: 'active', cancel_at_period_end: false,
    current_period_end: Math.floor(Date.now() / 1000) + 365 * 86400,
    items: { data: [{ price: { unit_amount: 249000, recurring: { interval: 'year' } } }] },
  }));
  check('subscription.updated accepted', r4.status === 200);
  s = await subRow(org.id); e = await entRow(org.id);
  check('upgrade mapped: plan=premium, interval=year', s?.plan === 'premium' && s?.billing_interval === 'year');
  check('entitlements: unlimited MCA positions', e?.features?.mcaPositionsLimit === null);

  // 5. payment failure → dunning grace
  const r5 = await send(evt('invoice.payment_failed', { customer: cus, subscription: sub }));
  check('invoice.payment_failed accepted', r5.status === 200);
  s = await subRow(org.id); e = await entRow(org.id);
  check('status past_due + grace window set', s?.status === 'past_due' && Boolean(s?.grace_period_ends_at));
  check('entitlements state = grace (features intact)', e?.state === 'grace' && e?.features?.scenarios === true);

  // 6. payment recovers → active again
  const r6 = await send(evt('invoice.payment_succeeded', { customer: cus, subscription: sub }));
  check('invoice.payment_succeeded accepted', r6.status === 200);
  s = await subRow(org.id); e = await entRow(org.id);
  check('dunning cleared → active', s?.status === 'active' && s?.payment_failed_at === null && e?.state === 'active');

  // 7. cancellation → back to demo entitlements
  const r7 = await send(evt('customer.subscription.deleted', { id: sub, customer: cus, status: 'canceled' }));
  check('subscription.deleted accepted', r7.status === 200);
  e = await entRow(org.id);
  check('entitlements fall back to demo on cancel', e?.plan === 'demo' && e?.features?.integrationsEnabled === false);

  // 8. out-of-order: subscription.created before checkout → deferred, then replayed
  const org2 = await makeOrg(2);
  const cus2 = `cus_test_${stamp}_b`;
  const sub2 = `sub_test_${stamp}_b`;
  const early = await send(evt('customer.subscription.created', {
    id: sub2, customer: cus2, status: 'active', cancel_at_period_end: false,
    current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400,
    items: { data: [{ price: { unit_amount: 4900, recurring: { interval: 'month' } } }] },
  }));
  const earlyBody = await early.json();
  check('early subscription event deferred (no mapping yet)', earlyBody.deferred === true);
  await send(evt('checkout.session.completed', {
    id: `cs_test_${stamp}_b`, mode: 'subscription', amount_total: 4900,
    client_reference_id: org2.id, customer: cus2, subscription: sub2,
  }));
  const s2 = await subRow(org2.id);
  const e2 = await entRow(org2.id);
  check('replay after mapping: starter subscription live', s2?.plan === 'starter' && s2?.status === 'active');
  check('starter entitlements: scenarios locked, integrations on',
    e2?.features?.scenarios === false && e2?.features?.integrationsEnabled === true);
  const { data: pendingLeft } = await admin
    .from('stripe_webhook_events').select('id').eq('customer_id', cus2).eq('processed', false);
  check('no unprocessed events left after replay', (pendingLeft ?? []).length === 0);
} catch (err) {
  check('script ran to completion', false, err.stack ?? err.message);
} finally {
  for (const u of users) {
    const { data: ms } = await admin.from('organization_members').select('organization_id').eq('user_id', u.id);
    for (const m of ms ?? []) await admin.from('organizations').delete().eq('id', m.organization_id);
    await admin.auth.admin.deleteUser(u.id);
  }
  await admin.from('stripe_webhook_events').delete().like('id', 'evt_test_%');
  console.log(failures === 0 ? '\nAll webhook checks passed.' : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}
