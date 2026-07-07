/** Delete every org and test user in this dev project (error-checked). */
import { createClient } from '@supabase/supabase-js';
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data: orgs } = await admin.from('organizations').select('id, name');
for (const o of orgs ?? []) {
  const { error } = await admin.from('organizations').delete().eq('id', o.id);
  console.log(error ? `FAILED ${o.name}: ${error.message}` : `deleted org: ${o.name}`);
}
const { data: users } = await admin.auth.admin.listUsers({ perPage: 200 });
for (const u of users?.users ?? []) {
  if (/@example\.com$/.test(u.email ?? '')) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    console.log(error ? `FAILED ${u.email}: ${error.message}` : `deleted user: ${u.email}`);
  }
}
const { count } = await admin.from('organizations').select('*', { count: 'exact', head: true });
console.log('orgs remaining:', count);
