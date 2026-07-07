import { createClient } from '@supabase/supabase-js';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const email = `seed-test-${Date.now()}@example.com`;
const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password: 'Test-1234!', email_confirm: true });
if (ue) throw ue;
const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
await client.auth.signInWithPassword({ email, password: 'Test-1234!' });
const { data: org, error } = await client.rpc('create_organization', { p_name: 'Seed Smoke Test', p_timezone: 'America/New_York' });
if (error) { console.error('RPC FAILED:', error.message); process.exit(1); }
const tables = ['bank_accounts','bank_transactions','heron_summaries','invoices','bills','mca_positions','mca_payments','reconciliations','forecasts','forecast_lines','alerts','financing_offers','scenarios','scenario_items','notifications'];
for (const t of tables) {
  const { count } = await admin.from(t).select('*', { count: 'exact', head: true }).eq('organization_id', org.id);
  console.log(`${t}: ${count}`);
}
const { data: recons } = await admin.from('reconciliations').select('period_start,revenue_cents,calculated_owed_cents,actual_paid_cents,variance_cents,status').eq('organization_id', org.id).order('period_start');
console.log('reconciliations detail:', JSON.stringify(recons, null, 1));
const { data: hs } = await admin.from('heron_summaries').select('month,revenue_cents,expenses_cents,net_cents').eq('organization_id', org.id).order('month');
console.log('heron months:', hs.map(h => `${h.month}: rev $${(h.revenue_cents/100).toFixed(0)} exp $${(h.expenses_cents/100).toFixed(0)}`).join('\n'));
const { data: fl } = await admin.from('forecast_lines').select('projected_balance_cents').eq('organization_id', org.id).order('projected_balance_cents').limit(1);
console.log('forecast low:', fl[0].projected_balance_cents / 100);
// cleanup
await admin.from('organizations').delete().eq('id', org.id);
await admin.auth.admin.deleteUser(u.user.id);
console.log('cleaned up');
