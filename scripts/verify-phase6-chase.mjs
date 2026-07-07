/**
 * Phase 6 verification: chase sequences end-to-end with REAL email sends
 * (Resend test inbox), plus QBO OAuth flow integrity. Uses a throwaway org's
 * seeded demo invoices; cleans up after.
 *
 * Run (dev server must be up): node --env-file=.env.local scripts/verify-phase6-chase.mjs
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
  for (let i = 0; i * CHUNK < value.length; i++) {
    chunks.push([`${name}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK)]);
  }
  return chunks;
}

const stamp = Date.now();
let user;

try {
  const email = `chase-test-${stamp}@example.com`;
  const password = `Test-${stamp}!`;
  ({ data: { user } } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: 'Chase Tester' },
  }));
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: signIn } = await client.auth.signInWithPassword({ email, password });
  const { data: org } = await client.rpc('create_organization', { p_name: 'Chase E2E Test' });
  // paid plan → integrations + chase unlocked
  await admin.from('subscriptions').insert({
    organization_id: org.id,
    plan: 'pro',
    status: 'active',
    stripe_customer_id: `cus_chasetest_${stamp}`,
  });
  const cookie = sessionCookies(signIn.session).map(([n, v]) => `${n}=${v}`).join('; ');

  // 1. QBO connect: signed-state redirect to Intuit
  const connect = await fetch(`${base}/api/qbo/connect`, { headers: { Cookie: cookie }, redirect: 'manual' });
  const location = connect.headers.get('location') ?? '';
  check('QBO connect redirects to Intuit consent', connect.status === 307 && location.includes('appcenter.intuit.com'), `got ${connect.status}`);
  check('redirect carries client id, redirect_uri, and signed state',
    location.includes('client_id=') && location.includes('qbo-callback') && /state=[^&]+\.[^&]+/.test(location));

  // 2. qbo-callback rejects forged state (redirects to error, writes nothing)
  const forged = await fetch(
    `${url}/functions/v1/qbo-callback?code=fake&realmId=123&state=${Buffer.from('{"orgId":"x"}').toString('base64url')}.deadbeef`,
    { redirect: 'manual' },
  );
  check('qbo-callback bounces forged state to error', forged.status === 302 && (forged.headers.get('location') ?? '').includes('qbo=error'));

  // 3. default sequence bootstraps with the spec steps
  const seqPage = await fetch(`${base}/invoices/sequences`, { headers: { Cookie: cookie } });
  await seqPage.text(); // stream fully — the page bootstraps the default sequence during render
  check('sequences page renders', seqPage.status === 200, `got ${seqPage.status}`);
  const { data: steps } = await admin
    .from('chase_steps').select('sequence_id, position, delay_days, tone')
    .eq('organization_id', org.id).order('position');
  const { data: seqRows } = await admin
    .from('chase_sequences').select('id, is_default').eq('organization_id', org.id);
  check('default sequence seeded: 5 steps at −3/0/+7/+14/+30',
    JSON.stringify((steps ?? []).map((s) => s.delay_days)) === JSON.stringify([-3, 0, 7, 14, 30]),
    `sequences=${seqRows?.length} steps=${JSON.stringify((steps ?? []).map((s) => s.delay_days))}`);

  // 4. enroll an overdue demo invoice (redirect its email to the Resend test inbox)
  const { data: invoice } = await admin
    .from('invoices').select('id, doc_number, due_date')
    .eq('organization_id', org.id).eq('doc_number', '1042').single();
  await admin.from('invoices').update({ customer_email: 'delivered@resend.dev' }).eq('id', invoice.id);

  const enroll = await fetch(`${base}/api/chase/enroll`, {
    method: 'POST',
    headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ invoiceId: invoice.id }),
  });
  const enrollBody = await enroll.json().catch(() => ({}));
  check('enrollment created for overdue invoice', enroll.status === 200, JSON.stringify(enrollBody));
  check('overdue invoice starts at the final step (calendar already passed steps 1–4)', enrollBody.startStep === 5, `step ${enrollBody.startStep}`);

  const dup = await fetch(`${base}/api/chase/enroll`, {
    method: 'POST',
    headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ invoiceId: invoice.id }),
  });
  check('double-enrollment is rejected', dup.status === 409);

  // 5. force it due and process — a REAL email goes to Resend's test inbox
  await admin
    .from('chase_enrollments')
    .update({ next_send_at: new Date(Date.now() - 60_000).toISOString() })
    .eq('organization_id', org.id);
  const proc = await fetch(`${base}/api/chase/process`, { method: 'POST', headers: { Cookie: cookie } });
  const procBody = await proc.json().catch(() => ({}));
  check('processor ran', proc.status === 200, JSON.stringify(procBody));
  // the processor is global by design — assert on OUR org's rows instead
  const { count: sentCount } = await admin
    .from('chase_emails')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', org.id)
    .eq('status', 'sent');
  check('exactly one email sent for this org', sentCount === 1, `count ${sentCount}`);

  const { data: sentEmail } = await admin
    .from('chase_emails').select('status, resend_message_id, subject, to_email, reply_to, body_html')
    .eq('organization_id', org.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
  check('chase email logged as sent with a Resend message id',
    sentEmail?.status === 'sent' && Boolean(sentEmail?.resend_message_id));
  check('subject rendered with real values (final notice for #1042)',
    Boolean(sentEmail?.subject?.includes('1042')) && !sentEmail?.subject?.includes('{'), sentEmail?.subject);
  check('reply-to is the user’s own email', sentEmail?.reply_to === email);
  check('footer carries the business name', Boolean(sentEmail?.body_html?.includes('Chase E2E Test')));

  const { data: enrollment } = await admin
    .from('chase_enrollments').select('status, current_step')
    .eq('organization_id', org.id).limit(1).single();
  check('enrollment completed after the final step', enrollment?.status === 'completed');

  // 6. paid invoices pause instead of sending
  const { data: invoice2 } = await admin
    .from('invoices').select('id')
    .eq('organization_id', org.id).eq('doc_number', '1047').single();
  await admin.from('invoices').update({ customer_email: 'delivered@resend.dev' }).eq('id', invoice2.id);
  await fetch(`${base}/api/chase/enroll`, {
    method: 'POST',
    headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ invoiceId: invoice2.id }),
  });
  await admin.from('invoices').update({ status: 'paid', balance_cents: 0 }).eq('id', invoice2.id);
  await admin.from('chase_enrollments')
    .update({ next_send_at: new Date(Date.now() - 60_000).toISOString() })
    .eq('organization_id', org.id).eq('status', 'active');
  const proc2 = await fetch(`${base}/api/chase/process`, { method: 'POST', headers: { Cookie: cookie } });
  const proc2Body = await proc2.json().catch(() => ({}));
  check('paid invoice pauses without sending', proc2Body.sent === 0 && proc2Body.paused === 1, JSON.stringify(proc2Body));

  // 7. A/P vendor notice — real send
  const { data: bill } = await admin
    .from('bills').select('id')
    .eq('organization_id', org.id).limit(1).single();
  await admin.from('bills')
    .update({ vendor_email: 'delivered@resend.dev', planned_payment_date: new Date(Date.now() + 5 * 86400e3).toISOString().slice(0, 10) })
    .eq('id', bill.id);
  const notice = await fetch(`${base}/api/chase/ap-notice`, {
    method: 'POST',
    headers: { Cookie: cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ billId: bill.id }),
  });
  const noticeBody = await notice.json().catch(() => ({}));
  check('A/P vendor notice sent', notice.status === 200 && Boolean(noticeBody.messageId), JSON.stringify(noticeBody));

  // 8. deployed chase-sender requires auth (JWT on)
  const bare = await fetch(`${url}/functions/v1/chase-sender`, { method: 'POST' });
  check('deployed chase-sender rejects unauthenticated calls', bare.status === 401, `got ${bare.status}`);
} catch (err) {
  check('script ran to completion', false, err.stack ?? err.message);
} finally {
  if (user) {
    const { data: ms } = await admin.from('organization_members').select('organization_id').eq('user_id', user.id);
    for (const m of ms ?? []) await admin.from('organizations').delete().eq('id', m.organization_id);
    await admin.auth.admin.deleteUser(user.id);
  }
  console.log(failures === 0 ? '\nAll Phase 6 checks passed.' : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}
