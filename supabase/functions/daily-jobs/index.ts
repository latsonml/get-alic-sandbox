/**
 * Scheduled jobs — invoked by pg_cron via private.invoke_edge_job().
 * Auth: x-jobs-secret header must match the JOBS_SECRET function secret
 * (stored server-side only; the SQL side reads it from private.job_config).
 *
 * Tasks:
 *   { task: "refresh" }  — every 4h: Plaid + QBO re-sync per org
 *   { task: "daily" }    — 06:00 UTC: forecast recompute + alert evaluation
 *                          (+ monthly reconciliation on the 1st, Phase 9)
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { syncPlaidItem, type SyncEnv } from '../_shared/plaid-sync.ts';
import { syncQbo, type QboSyncEnv } from '../_shared/qbo-sync.ts';
import { recomputeForecast } from '../_shared/forecast.ts';
import { runAlertsForOrg, type AlertsEnv } from '../_shared/alerts.ts';
import { runMonthlyReconciliations } from '../_shared/reconciliation-runner.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const JOBS_SECRET = Deno.env.get('JOBS_SECRET') ?? '';

const plaidEnv: SyncEnv = {
  plaidClientId: Deno.env.get('PLAID_CLIENT_ID') ?? '',
  plaidSecret: Deno.env.get('PLAID_SECRET') ?? '',
  plaidEnv: Deno.env.get('PLAID_ENV') ?? 'sandbox',
  heronApiKey: Deno.env.get('HERON_API_KEY') ?? undefined,
  credentialsKey: Deno.env.get('CREDENTIALS_ENCRYPTION_KEY') ?? '',
};

const qboEnv: QboSyncEnv = {
  qbo: {
    clientId: Deno.env.get('QBO_CLIENT_ID') ?? '',
    clientSecret: Deno.env.get('QBO_CLIENT_SECRET') ?? '',
    env: Deno.env.get('QBO_ENV') ?? 'sandbox',
    redirectUri: Deno.env.get('QBO_REDIRECT_URI') ?? '',
  },
  credentialsKey: Deno.env.get('CREDENTIALS_ENCRYPTION_KEY') ?? '',
};

const alertsEnv: AlertsEnv = {
  resendApiKey: Deno.env.get('RESEND_API_KEY') ?? undefined,
  fallbackFrom: Deno.env.get('RESEND_FALLBACK_FROM') ?? 'onboarding@resend.dev',
  appUrl: Deno.env.get('APP_URL') ?? 'http://localhost:3000',
};

async function refreshTask() {
  const { data: integrations } = await admin
    .from('integrations')
    .select('id, organization_id, external_id, sync_cursor, provider')
    .eq('status', 'connected')
    .in('provider', ['plaid', 'quickbooks'])
    .limit(500);

  const summary = { plaid: 0, qbo: 0, failed: 0 };
  const touchedOrgs = new Set<string>();
  for (const integration of integrations ?? []) {
    try {
      if (integration.provider === 'plaid') {
        await syncPlaidItem(admin, plaidEnv, integration);
        summary.plaid++;
      } else {
        await syncQbo(admin, qboEnv, integration);
        summary.qbo++;
      }
      touchedOrgs.add(integration.organization_id);
    } catch (err) {
      summary.failed++;
      await admin.from('job_runs').insert({
        organization_id: integration.organization_id,
        job_name: `refresh-${integration.provider}`,
        status: 'failed',
        error: String(err),
        finished_at: new Date().toISOString(),
      });
    }
  }
  for (const orgId of touchedOrgs) {
    await recomputeForecast(admin, orgId).catch(() => {});
  }
  return summary;
}

async function dailyTask() {
  const { data: orgs } = await admin.from('organizations').select('id').limit(500);
  const today = new Date();
  const isFirstOfMonth = today.getUTCDate() === 1;

  const summary = { forecasts: 0, alertsFired: 0, alertsResolved: 0, reconciliations: 0, failed: 0 };
  for (const org of orgs ?? []) {
    try {
      await recomputeForecast(admin, org.id);
      summary.forecasts++;
      const { fired, resolved } = await runAlertsForOrg(admin, alertsEnv, org.id);
      summary.alertsFired += fired;
      summary.alertsResolved += resolved;
      if (isFirstOfMonth) {
        summary.reconciliations += await runMonthlyReconciliations(admin, org.id);
      }

      // refund-request follow-ups due (funder hasn't responded)
      const { data: dueFollowups } = await admin
        .from('reconciliation_emails')
        .select('id, sent_to, reconciliation:reconciliations(status, position:mca_positions(funder_name))')
        .eq('organization_id', org.id)
        .eq('status', 'sent')
        .lte('followup_due_at', new Date().toISOString());
      for (const f of dueFollowups ?? []) {
        if (f.reconciliation?.status !== 'sent') continue;
        await admin.from('notifications').insert({
          organization_id: org.id,
          notif_type: 'recon_followup_due',
          title: `Follow up with ${f.reconciliation?.position?.funder_name ?? 'the funder'}`,
          body: `No response recorded to your refund request (${f.sent_to}). Time to nudge them.`,
          link: '/advances',
        });
        const next = new Date();
        next.setUTCDate(next.getUTCDate() + 7);
        await admin
          .from('reconciliation_emails')
          .update({ followup_due_at: next.toISOString() })
          .eq('id', f.id);
      }
    } catch (err) {
      summary.failed++;
      await admin.from('job_runs').insert({
        organization_id: org.id,
        job_name: 'daily-jobs',
        status: 'failed',
        error: String(err),
        finished_at: new Date().toISOString(),
      });
    }
  }
  return summary;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!JOBS_SECRET || req.headers.get('x-jobs-secret') !== JOBS_SECRET) {
    return new Response('unauthorized', { status: 401 });
  }

  const { task } = (await req.json().catch(() => ({}))) as { task?: string };
  const jobName = task === 'refresh' ? 'refresh-jobs' : 'daily-jobs';
  const { data: job } = await admin
    .from('job_runs')
    .insert({ job_name: jobName, status: 'running' })
    .select('id')
    .single();

  try {
    const result = task === 'refresh' ? await refreshTask() : await dailyTask();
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
