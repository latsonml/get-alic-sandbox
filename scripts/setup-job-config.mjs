import { createClient } from '@supabase/supabase-js';
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const secret = process.env.JOBS_SECRET;
const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1`;
let r = await admin.rpc('set_job_config', { p_key: 'functions_base_url', p_value: base });
if (r.error) throw r.error;
r = await admin.rpc('set_job_config', { p_key: 'jobs_secret', p_value: secret });
if (r.error) throw r.error;
console.log('job_config set:', base);
// verify daily-jobs auth: wrong secret 401, right secret runs "daily"
const bad = await fetch(`${base}/daily-jobs`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-jobs-secret': 'wrong' }, body: '{"task":"daily"}' });
console.log('wrong secret →', bad.status);
const good = await fetch(`${base}/daily-jobs`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-jobs-secret': secret }, body: '{"task":"daily"}' });
console.log('right secret →', good.status, await good.text());
