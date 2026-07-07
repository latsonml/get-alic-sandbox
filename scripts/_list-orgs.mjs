import { createClient } from '@supabase/supabase-js';
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data: orgs } = await admin.from('organizations').select('id, name, created_at');
for (const o of orgs ?? []) console.log(o.created_at.slice(0,16), '|', o.name, '|', o.id);
const { data: users } = await admin.auth.admin.listUsers({ perPage: 200 });
console.log('--- users:', (users?.users ?? []).map(u => u.email).join(', '));
