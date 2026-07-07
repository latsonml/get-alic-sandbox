/**
 * Phase 9 verification: MCA positions end-to-end against the live stack —
 * plan-gated creation, funder-debit auto-matching against the seeded bank
 * feed, reconciliation math from Heron summaries, clause gating, and a real
 * refund-request email (Resend test inbox). Cleans up after.
 *
 * Run (dev server must be up): node --env-file=.env.local scripts/verify-phase9-mca.mjs
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ref = new URL(url).hostname.split('.')[0];
const base = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${label}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
}

function sessionCookies(session) {
  const value = 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url');
  const CHUNK = 3180;
  const name = `sb-${ref}-auth-token`;
  if (value.length <= CHUNK) return [[name, value]];
  const chunks = [];
  for (let i = 0; i * CHUNK < value.length; i++) chunks.push([`${name}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK)]);
  return chunks;
}

const stamp = Date.now();
let user;

try {
  const email = `mca-test-${stamp}@example.com`;
  const password = `Test-${stamp}!`;
  ({ data: { user } } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: 'MCA Tester' },
  }));
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: signIn } = await client.auth.signInWithPassword({ email, password });
  const { data: org } = await client.rpc('create_organization', { p_name: 'MCA E2E Run' });
  const cookie = sessionCookies(signIn.session).map(([n, v]) => `${n}=${v}`).join('; ');

  const positionBody = (funder) => ({
    funder_name: funder,
    funded_amount_cents: 15000000,
    factor_rate: 1.38,
    payback_amount_cents: 20700000,
    specified_percentage: 0.12,
    funded_date: new Date(Date.now() - 200 * 86400e3).toISOString().slice(0, 10),
    reconciliation_email: 'delivered@resend.dev',
    payment_amount_cents: 287500,
    payment_frequency: 'weekly',
    reconciliation_clause_found: true,
    reconciliation_clause_text: 'Purchaser shall reconcile amounts remitted against the Specified Percentage of actual receipts and refund any excess within ten business days.',
    reconciliation_clause_section: 'Section 4(c)',
  });

  // 1. gating: demo org (no subscription) allows exactly ONE position (demo limit),
  //    but the seeded demo position already occupies it → 402
  const gated = await fetch(`${base}/api/mca/positions`, {
    method: 'POST', headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify(positionBody('Gate Check Funding')),
  });
  check('demo org at position limit → upgrade prompt (402)', gated.status === 402, `got ${gated.status}`);

  // 2. premium subscription unlocks unlimited positions; drop the demo
  //    position first so its tagged debits are freed (transactions can only
  //    belong to one position — the real add-your-own-advance flow)
  await admin.from('mca_positions').delete().eq('organization_id', org.id).eq('is_demo', true);
  await admin.from('subscriptions').insert({
    organization_id: org.id, plan: 'premium', status: 'active',
    stripe_customer_id: `cus_mcatest_${stamp}`,
  });
  const created = await fetch(`${base}/api/mca/positions`, {
    method: 'POST', headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify(positionBody('Rapid Advance Funding')),
  });
  const createdBody = await created.json().catch(() => ({}));
  check('position created on premium', created.status === 200, JSON.stringify(createdBody));
  const positionId = createdBody.positionId;

  // 3. auto-matching found the seeded weekly Rapid Advance debits
  check('funder debits auto-matched from the bank feed', (createdBody.match?.confirmed ?? 0) >= 20, JSON.stringify(createdBody.match));

  // 4. first reconciliation computed from Heron summaries at save time
  check('first reconciliation ran at save (last full month)', Boolean(createdBody.firstReconciliation), JSON.stringify(createdBody.firstReconciliation));
  const { data: recon } = await admin
    .from('reconciliations')
    .select('id, revenue_cents, calculated_owed_cents, actual_paid_cents, variance_cents, methodology, status')
    .eq('position_id', positionId).single();
  check('variance = paid − (revenue × 12%)',
    recon.variance_cents === recon.actual_paid_cents - Math.round(recon.revenue_cents * 0.12));
  check('methodology documents Heron months', recon.methodology?.source === 'heron_summaries' && recon.methodology?.months?.length > 0);

  // 5. custom-period reconciliation + duplicate guard
  const start2 = new Date(Date.now() - 95 * 86400e3).toISOString().slice(0, 10);
  const end2 = new Date(Date.now() - 65 * 86400e3).toISOString().slice(0, 10);
  const custom = await fetch(`${base}/api/mca/reconcile`, {
    method: 'POST', headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ positionId, periodStart: start2, periodEnd: end2 }),
  });
  check('custom-period reconciliation runs', custom.status === 200, `got ${custom.status}`);
  const dupe = await fetch(`${base}/api/mca/reconcile`, {
    method: 'POST', headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ positionId, periodStart: start2, periodEnd: end2 }),
  });
  check('duplicate period is rejected', dupe.status === 409);

  // 6. refund email: preview carries the reconciliation math + clause citation
  if (recon.variance_cents > 0) {
    const preview = await fetch(`${base}/api/mca/recon-email`, {
      method: 'POST', headers: { Cookie: cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ reconciliationId: recon.id }),
    });
    const pv = await preview.json().catch(() => ({}));
    check('refund email preview renders', preview.status === 200, JSON.stringify(pv).slice(0, 200));
    check('preview cites the clause section', Boolean(pv.preview?.body?.includes('Section 4(c)')));
    check('preview carries the variance figure', Boolean(pv.preview?.body?.includes(
      (recon.variance_cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' }),
    )));
    check('no unfilled merge variables', !/{[a-z_]+}/.test(pv.preview?.body ?? '{x}'));

    // 7. approve & send (real email to Resend's test inbox)
    const send = await fetch(`${base}/api/mca/recon-email`, {
      method: 'POST', headers: { Cookie: cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ reconciliationId: recon.id, send: true }),
    });
    check('refund request actually sends', send.status === 200, `got ${send.status}`);
    const { data: reconAfter } = await admin.from('reconciliations').select('status').eq('id', recon.id).single();
    check('reconciliation status → sent', reconAfter?.status === 'sent');
    const { data: emailLog } = await admin
      .from('reconciliation_emails')
      .select('status, resend_message_id, followup_due_at')
      .eq('reconciliation_id', recon.id).single();
    check('email logged with follow-up reminder scheduled',
      emailLog?.status === 'sent' && Boolean(emailLog?.resend_message_id) && Boolean(emailLog?.followup_due_at));
  } else {
    check('demo data produced an overpayment to reconcile', false, `variance ${recon.variance_cents}`);
  }

  // 8. clause gating: a position WITHOUT a reconciliation clause refuses to email
  const noClause = await fetch(`${base}/api/mca/positions`, {
    method: 'POST', headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ ...positionBody('Shady Capital Group'), reconciliation_clause_found: false, reconciliation_clause_text: null, reconciliation_clause_section: null }),
  });
  const noClauseBody = await noClause.json().catch(() => ({}));
  const { data: shadyRecon } = await admin
    .from('reconciliations').select('id').eq('position_id', noClauseBody.positionId).maybeSingle();
  if (shadyRecon) {
    const blocked = await fetch(`${base}/api/mca/recon-email`, {
      method: 'POST', headers: { Cookie: cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ reconciliationId: shadyRecon.id }),
    });
    check('no clause → refund request blocked (409)', blocked.status === 409, `got ${blocked.status}`);
  } else {
    check('no-clause position still tracked (recon exists)', false, 'no reconciliation row');
  }

  // 9. pages render
  for (const p of ['/advances', `/advances/${positionId}`, '/advances/new']) {
    const r = await fetch(`${base}${p}`, { headers: { Cookie: cookie } });
    check(`${p} renders`, r.status === 200, `got ${r.status}`);
  }
} catch (err) {
  check('script ran to completion', false, err.stack ?? err.message);
} finally {
  if (user) {
    const { data: ms } = await admin.from('organization_members').select('organization_id').eq('user_id', user.id);
    for (const m of ms ?? []) await admin.from('organizations').delete().eq('id', m.organization_id);
    await admin.auth.admin.deleteUser(user.id);
  }
  console.log(failures === 0 ? '\nAll Phase 9 checks passed.' : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}
