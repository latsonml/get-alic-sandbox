/**
 * Phase 4 end-to-end verification against Plaid Sandbox + the live Supabase
 * project + the deployed plaid-webhook function.
 *
 * Flow: throwaway user/org → simulate paid subscription → sandbox public
 * token → /api/plaid/exchange through the real route (auth cookie) → assert
 * integration/credentials/accounts/transactions/summaries → fire a sandbox
 * webhook at the DEPLOYED function → assert the sync job ran → clean up.
 *
 * Run (dev server must be up): node --env-file=.env.local scripts/verify-phase4-plaid.mjs
 */
import { createClient } from '@supabase/supabase-js';
import { webcrypto } from 'node:crypto';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ref = new URL(url).hostname.split('.')[0];
const base = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const PLAID = `https://${process.env.PLAID_ENV ?? 'sandbox'}.plaid.com`;

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${label}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
}

async function plaidPost(path, body) {
  const res = await fetch(`${PLAID}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_id: process.env.PLAID_CLIENT_ID,
      secret: process.env.PLAID_SECRET,
      ...body,
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`plaid ${path}: ${json.error_code} ${json.error_message}`);
  return json;
}

function sessionCookies(session) {
  const value = 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url');
  const CHUNK = 3180;
  const name = `sb-${ref}-auth-token`;
  if (value.length <= CHUNK) return [[name, value]];
  const chunks = [];
  for (let i = 0; i * CHUNK < value.length; i++) {
    chunks.push([`${name}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK)]);
  }
  return chunks;
}

async function decryptPayload(payload, keyB64) {
  const raw = Buffer.from(keyB64, 'base64');
  const key = await webcrypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']);
  const packed = Buffer.from(payload.slice(3), 'base64');
  const plaintext = await webcrypto.subtle.decrypt(
    { name: 'AES-GCM', iv: packed.subarray(0, 12) },
    key,
    packed.subarray(12),
  );
  return JSON.parse(Buffer.from(plaintext).toString());
}

const stamp = Date.now();
let user;

try {
  // 1. user + org + simulated pro subscription (integrations unlocked)
  const email = `plaid-test-${stamp}@example.com`;
  const password = `Test-${stamp}!`;
  ({ data: { user } } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: 'Plaid Tester' },
  }));
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  const { data: signIn } = await client.auth.signInWithPassword({ email, password });
  const { data: org } = await client.rpc('create_organization', { p_name: 'Plaid E2E Test' });
  await admin.from('subscriptions').insert({
    organization_id: org.id,
    plan: 'pro',
    status: 'active',
    stripe_customer_id: `cus_plaidtest_${stamp}`,
  });
  const cookie = sessionCookies(signIn.session).map(([n, v]) => `${n}=${v}`).join('; ');

  // 2. gating: link-token requires a paid plan (fresh demo org would 402) —
  //    with the pro subscription it must succeed
  const lt = await fetch(`${base}/api/plaid/link-token`, { method: 'POST', headers: { Cookie: cookie } });
  check('link-token route returns a token for paid org', lt.status === 200, `got ${lt.status}`);

  // 3. sandbox public token → exchange through the real route
  const { public_token } = await plaidPost('/sandbox/public_token/create', {
    institution_id: 'ins_109508',
    initial_products: ['transactions'],
    options: { webhook: process.env.PLAID_WEBHOOK_URL },
  });
  const t0 = Date.now();
  const ex = await fetch(`${base}/api/plaid/exchange`, {
    method: 'POST',
    headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ public_token }),
  });
  const exBody = await ex.json().catch(() => ({}));
  check('exchange route succeeds', ex.status === 200, `got ${ex.status}: ${JSON.stringify(exBody)}`);
  console.log(`  (initial sync: ${exBody.added ?? '?'} added in ${((Date.now() - t0) / 1000).toFixed(1)}s, heronPushed=${exBody.heronPushed})`);

  // 4. persisted state
  const { data: integration } = await admin
    .from('integrations').select('*').eq('organization_id', org.id).eq('provider', 'plaid').single();
  check('integration row connected with cursor', integration?.status === 'connected' && Boolean(integration?.sync_cursor));
  const { data: cred } = await admin
    .from('integration_credentials').select('encrypted_payload').eq('integration_id', integration.id).single();
  check('credentials stored encrypted (v1: prefix, no raw token)', cred?.encrypted_payload?.startsWith('v1:') && !cred.encrypted_payload.includes('access-'));
  const decrypted = await decryptPayload(cred.encrypted_payload, process.env.CREDENTIALS_ENCRYPTION_KEY);
  check('credentials decrypt to a sandbox access token', decrypted.access_token?.startsWith('access-sandbox'));

  const { count: acctCount } = await admin
    .from('bank_accounts').select('*', { count: 'exact', head: true })
    .eq('organization_id', org.id).eq('is_demo', false);
  check('real (non-demo) bank accounts created', (acctCount ?? 0) > 0, `count ${acctCount}`);

  const { data: txns, count: txnCount } = await admin
    .from('bank_transactions').select('heron_category', { count: 'exact' })
    .eq('organization_id', org.id).eq('is_demo', false).limit(5);
  check('transactions imported from sandbox', (txnCount ?? 0) > 0, `count ${txnCount}`);
  check('transactions carry enrichment categories', (txns ?? []).every((t) => t.heron_category));

  const { data: summaries } = await admin
    .from('heron_summaries').select('month, revenue_cents, is_demo').eq('organization_id', org.id).eq('is_demo', false);
  check('monthly summaries recomputed from live data', (summaries ?? []).length > 0);

  // 5. fire a sandbox webhook at the DEPLOYED function and watch the job land
  await plaidPost('/sandbox/item/fire_webhook', {
    access_token: decrypted.access_token,
    webhook_code: 'SYNC_UPDATES_AVAILABLE',
  });
  // wait for a TERMINAL job status — webhook sync can take a while cold
  let job = null;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const { data } = await admin
      .from('job_runs').select('status, payload, error').eq('organization_id', org.id)
      .eq('job_name', 'plaid-sync').order('started_at', { ascending: false }).limit(1).maybeSingle();
    if (data && data.status !== 'running') {
      job = data;
      break;
    }
  }
  check('deployed plaid-webhook verified + ran the sync job', job?.status === 'success', JSON.stringify(job));

  // 6. webhook rejects unsigned requests
  const unsigned = await fetch(process.env.PLAID_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'fake' }),
  });
  check('plaid-webhook rejects unsigned requests (401)', unsigned.status === 401, `got ${unsigned.status}`);
} catch (err) {
  check('script ran to completion', false, err.stack ?? err.message);
} finally {
  if (user) {
    const { data: ms } = await admin.from('organization_members').select('organization_id').eq('user_id', user.id);
    for (const m of ms ?? []) await admin.from('organizations').delete().eq('id', m.organization_id);
    await admin.auth.admin.deleteUser(user.id);
  }
  console.log(failures === 0 ? '\nAll Phase 4 checks passed.' : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}
