/**
 * Phase 2 SSR verification: creates a throwaway user + seeded org, builds the
 * @supabase/ssr auth cookie, fetches the authenticated pages from the dev
 * server, and asserts the seeded data actually renders. Cleans up after.
 *
 * Run (dev server must be up): node --env-file=.env.local scripts/verify-phase2-ui.mjs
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

/** Serialize a session the way @supabase/ssr stores it (base64url + chunking). */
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
  const email = `ui-test-${stamp}@example.com`;
  const password = `Test-${stamp}!`;
  ({ data: { user } } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: 'Riley Verification' },
  }));

  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  const { data: signIn } = await client.auth.signInWithPassword({ email, password });
  const { data: org, error: orgError } = await client.rpc('create_organization', {
    p_name: 'Harbor & Main Coffee',
    p_timezone: 'America/New_York',
  });
  check('org created with demo seed', !orgError, orgError?.message);

  const cookieHeader = sessionCookies(signIn.session)
    .map(([n, v]) => `${n}=${v}`)
    .join('; ');

  async function page(path) {
    const res = await fetch(`${base}${path}`, {
      headers: { Cookie: cookieHeader },
      redirect: 'manual',
    });
    return { status: res.status, html: res.status === 200 ? await res.text() : '' };
  }

  // dashboard
  const dash = await page('/dashboard');
  check('dashboard renders (200)', dash.status === 200, `got ${dash.status}`);
  check('dashboard shows org name', dash.html.includes('Harbor &amp; Main Coffee'));
  check('dashboard shows cash total ($132,570)', dash.html.includes('132,570'));
  check('dashboard shows shortfall alert', dash.html.includes('projected to fall below $25,000'));
  check('dashboard shows MCA funder', dash.html.includes('Rapid Advance Funding'));
  check('dashboard shows overdue customer', dash.html.includes('Blue Bottle Distribution'));
  check('dashboard shows demo banner', dash.html.includes('sample data'));

  // forecast
  const forecast = await page('/forecast');
  check('forecast renders', forecast.status === 200, `got ${forecast.status}`);
  check('forecast shows buffer note', forecast.html.includes('buffer'));

  // advances (list) + position detail (clause/terms moved there in Phase 9)
  const advances = await page('/advances');
  check('advances renders', advances.status === 200, `got ${advances.status}`);
  check('advances shows APR equivalent', /~\d{2,3}%/.test(advances.html));
  const { data: demoPosition } = await admin
    .from('mca_positions').select('id').eq('organization_id', org.id).limit(1).single();
  const detail = await page(`/advances/${demoPosition.id}`);
  check('advance detail renders', detail.status === 200, `got ${detail.status}`);
  check('detail shows reconciliation clause section', detail.html.includes('Section 4(c)'));
  check('detail shows specified percentage', detail.html.includes('12.0% of receipts'));

  // invoices, accounts, scenarios, financing, alerts, settings
  for (const p of ['/invoices', '/accounts', '/scenarios', '/financing', '/alerts', '/settings']) {
    const r = await page(p);
    check(`${p} renders`, r.status === 200, `got ${r.status}`);
  }

  // upgrade: payment links must carry client_reference_id=<orgId>
  const upgrade = await page('/upgrade');
  check('upgrade renders', upgrade.status === 200, `got ${upgrade.status}`);
  const linkCount = (upgrade.html.match(/buy\.stripe\.com/g) ?? []).length;
  check('upgrade shows Stripe payment links', linkCount >= 2, `found ${linkCount}`);
  check(
    'payment links carry client_reference_id for webhook mapping',
    upgrade.html.includes(`client_reference_id=${org.id}`),
  );

  // signed-out request bounces
  const anon = await fetch(`${base}/dashboard`, { redirect: 'manual' });
  check('signed-out dashboard redirects to login', anon.status === 307);
} catch (err) {
  check('script ran to completion', false, err.stack ?? err.message);
} finally {
  if (user) {
    const { data: ms } = await admin
      .from('organization_members')
      .select('organization_id')
      .eq('user_id', user.id);
    for (const m of ms ?? []) await admin.from('organizations').delete().eq('id', m.organization_id);
    await admin.auth.admin.deleteUser(user.id);
  }
  console.log(failures === 0 ? '\nAll UI checks passed.' : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}
