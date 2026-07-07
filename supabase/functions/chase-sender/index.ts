/**
 * Scheduled chase-email processor — invoked by pg_cron through
 * private.invoke_edge_job(). Auth: x-jobs-secret must match JOBS_SECRET.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { processDueEnrollments, type ChaseEnv } from '../_shared/chase.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const env: ChaseEnv = {
  resendApiKey: Deno.env.get('RESEND_API_KEY') ?? '',
  fallbackFrom: Deno.env.get('RESEND_FALLBACK_FROM') ?? 'onboarding@resend.dev',
};

const JOBS_SECRET = Deno.env.get('JOBS_SECRET') ?? '';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!JOBS_SECRET || req.headers.get('x-jobs-secret') !== JOBS_SECRET) {
    return new Response('unauthorized', { status: 401 });
  }

  const { data: job } = await admin
    .from('job_runs')
    .insert({ job_name: 'chase-sender', status: 'running' })
    .select('id')
    .single();

  try {
    const result = await processDueEnrollments(admin, env);
    await admin
      .from('job_runs')
      .update({ status: 'success', finished_at: new Date().toISOString(), payload: result })
      .eq('id', job!.id);
    return Response.json(result);
  } catch (err) {
    await admin
      .from('job_runs')
      .update({ status: 'failed', error: String(err), finished_at: new Date().toISOString() })
      .eq('id', job!.id);
    return new Response('failed', { status: 500 });
  }
});
