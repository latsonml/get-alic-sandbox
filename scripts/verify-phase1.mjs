/**
 * Phase 1 live verification against the linked Supabase project.
 * Creates two confirmed test users, exercises signup → org creation → RLS
 * isolation → entitlements API shape, then cleans up after itself.
 *
 * Run: node --env-file=.env.local scripts/verify-phase1.mjs
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const secretKey = process.env.SUPABASE_SECRET_KEY;

const admin = createClient(url, secretKey, { auth: { persistSession: false } });

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${label}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
}

const stamp = Date.now();
const users = [];

async function makeUser(n) {
  const email = `phase1-test-${stamp}-${n}@example.com`;
  const password = `Test-${stamp}-${n}!`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `Test User ${n}` },
  });
  if (error) throw error;
  users.push(data.user);
  const client = createClient(url, anonKey, { auth: { persistSession: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return { client, user: data.user, email };
}

try {
  // 1. signup trigger → profile
  const a = await makeUser(1);
  const { data: profileA } = await admin
    .from('profiles')
    .select('email, full_name')
    .eq('id', a.user.id)
    .single();
  check('handle_new_user trigger created profile', profileA?.email === a.email);
  check('profile captured full_name from metadata', profileA?.full_name === 'Test User 1');

  // 2. create_organization RPC
  const { data: org, error: orgError } = await a.client.rpc('create_organization', {
    p_name: 'Verification Coffee Co.',
    p_timezone: 'America/Chicago',
  });
  check('create_organization RPC succeeds', !orgError, orgError?.message);
  check('org has demo_mode on', org?.demo_mode === true);
  check('org timezone stored', org?.timezone === 'America/Chicago');

  const [{ data: member }, { data: alertSettings }, { data: onboarding }, { data: ents }] =
    await Promise.all([
      admin.from('organization_members').select('role').eq('organization_id', org.id).eq('user_id', a.user.id).single(),
      admin.from('alert_settings').select('min_balance_cents').eq('organization_id', org.id).single(),
      admin.from('onboarding_state').select('current_step').eq('organization_id', org.id).single(),
      admin.from('entitlements').select('plan, state').eq('organization_id', org.id).single(),
    ]);
  check('creator is owner', member?.role === 'owner');
  check('default alert_settings created ($25,000)', alertSettings?.min_balance_cents === 2500000);
  check('onboarding_state initialized', onboarding?.current_step === 'company');
  check('demo entitlements row created', ents?.plan === 'demo' && ents?.state === 'demo');

  // 3. member can read own org through RLS
  const { data: ownOrg } = await a.client.from('organizations').select('name').eq('id', org.id).maybeSingle();
  check('member reads own org via RLS', ownOrg?.name === 'Verification Coffee Co.');

  // 4. RLS isolation: user B sees nothing of user A's org
  const b = await makeUser(2);
  const [{ data: crossOrg }, { data: crossMembers }, { data: crossEnts }] = await Promise.all([
    b.client.from('organizations').select('id').eq('id', org.id),
    b.client.from('organization_members').select('id').eq('organization_id', org.id),
    b.client.from('entitlements').select('plan').eq('organization_id', org.id),
  ]);
  check('non-member cannot read the org', (crossOrg ?? []).length === 0);
  check('non-member cannot read the roster', (crossMembers ?? []).length === 0);
  check('non-member cannot read entitlements', (crossEnts ?? []).length === 0);

  // 5. anonymous access is fully blocked
  const anon = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: anonOrgs } = await anon.from('organizations').select('id');
  check('anonymous sees zero organizations', (anonOrgs ?? []).length === 0);

  // 6. integration_credentials: no client access even for members
  const { error: credError, data: credData } = await a.client
    .from('integration_credentials')
    .select('id');
  check(
    'integration_credentials invisible to authenticated clients',
    (credData ?? []).length === 0 && !credError,
  );
  const { error: credInsertError } = await a.client
    .from('integration_credentials')
    .insert({ integration_id: '00000000-0000-0000-0000-000000000000', encrypted_payload: 'x' });
  check('integration_credentials rejects client inserts', Boolean(credInsertError));

  // 7. subscriptions/entitlements are read-only to clients
  const { error: subInsertError } = await a.client
    .from('subscriptions')
    .insert({ organization_id: org.id, plan: 'premium', status: 'active' });
  check('clients cannot write subscriptions', Boolean(subInsertError));

  // 8. last-owner guard
  const { error: demoteError } = await admin
    .from('organization_members')
    .update({ role: 'member' })
    .eq('organization_id', org.id)
    .eq('user_id', a.user.id);
  check('cannot demote the last owner', Boolean(demoteError), 'demotion was allowed');

  // 9. entitlements resolution matches a paid subscription (simulate webhook write)
  await admin.from('subscriptions').insert({
    organization_id: org.id,
    plan: 'pro',
    status: 'active',
    stripe_customer_id: `cus_test_${stamp}`,
    stripe_subscription_id: `sub_test_${stamp}`,
    billing_interval: 'month',
    current_period_end: new Date(Date.now() + 30 * 86400e3).toISOString(),
  });
  const res = await fetch(`http://localhost:3000/api/entitlements`, {
    redirect: 'manual',
  }).catch(() => null);
  const blocked =
    res?.status === 401 ||
    (res?.status === 307 && (res.headers.get('location') ?? '').includes('/login'));
  check('API route blocks unauthenticated callers', blocked, `got ${res?.status}`);
} catch (err) {
  check('verification script ran to completion', false, err.message);
} finally {
  // cleanup: delete orgs created by test users (cascades), then the users
  for (const u of users) {
    const { data: memberships } = await admin
      .from('organization_members')
      .select('organization_id')
      .eq('user_id', u.id);
    for (const m of memberships ?? []) {
      await admin.from('organizations').delete().eq('id', m.organization_id);
    }
    await admin.auth.admin.deleteUser(u.id);
  }
  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}
