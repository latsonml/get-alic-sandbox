/**
 * QuickBooks OAuth callback — /functions/v1/qbo-callback
 * (the redirect URI registered on the Intuit app)
 *
 * Verifies the HMAC-signed state (org + CSRF), exchanges the auth code,
 * stores encrypted tokens, runs the initial invoice/bill sync, and bounces
 * the user back to the app.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { verifyState } from '../_shared/signed-state.ts';
import { encryptJson } from '../_shared/crypto.ts';
import { exchangeAuthCode, syncQbo, type QboSyncEnv } from '../_shared/qbo-sync.ts';
import { recomputeForecast } from '../_shared/forecast.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const APP_URL = Deno.env.get('APP_URL') ?? 'http://localhost:3000';
const STATE_SECRET = Deno.env.get('CREDENTIALS_ENCRYPTION_KEY') ?? '';

const env: QboSyncEnv = {
  qbo: {
    clientId: Deno.env.get('QBO_CLIENT_ID') ?? '',
    clientSecret: Deno.env.get('QBO_CLIENT_SECRET') ?? '',
    env: Deno.env.get('QBO_ENV') ?? 'sandbox',
    redirectUri: Deno.env.get('QBO_REDIRECT_URI') ?? '',
  },
  credentialsKey: Deno.env.get('CREDENTIALS_ENCRYPTION_KEY') ?? '',
};

function bounce(path: string): Response {
  return Response.redirect(`${APP_URL}${path}`, 302);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const realmId = url.searchParams.get('realmId');
  const state = await verifyState<{ orgId: string; userId: string }>(
    url.searchParams.get('state'),
    STATE_SECRET,
  );

  if (!code || !realmId || !state?.orgId) {
    return bounce('/invoices?qbo=error');
  }

  try {
    const tokens = await exchangeAuthCode(env.qbo, code);

    const { data: integration, error: integError } = await admin
      .from('integrations')
      .upsert(
        {
          organization_id: state.orgId,
          provider: 'quickbooks',
          external_id: realmId,
          status: 'connected',
          settings: { linked_by: state.userId },
        },
        { onConflict: 'organization_id,provider,external_id' },
      )
      .select('id, organization_id, external_id')
      .single();
    if (integError || !integration) throw new Error(integError?.message ?? 'integration upsert');

    const encrypted = await encryptJson(tokens, env.credentialsKey);
    await admin
      .from('integration_credentials')
      .upsert({ integration_id: integration.id, encrypted_payload: encrypted }, { onConflict: 'integration_id' });

    const result = await syncQbo(admin, env, integration);
    await recomputeForecast(admin, state.orgId).catch(() => {});

    await admin.from('audit_log').insert({
      organization_id: state.orgId,
      actor_user_id: state.userId,
      action: 'integration.connected',
      target_type: 'integration',
      target_id: integration.id,
      metadata: { provider: 'quickbooks', ...result },
    });
    await admin.from('notifications').insert({
      organization_id: state.orgId,
      notif_type: 'integration_connected',
      title: 'QuickBooks connected',
      body: `${result.invoices} invoices and ${result.bills} bills synced.`,
      link: '/invoices',
    });

    return bounce('/invoices?qbo=connected');
  } catch (err) {
    console.error('qbo-callback failed', err);
    await admin.from('job_runs').insert({
      organization_id: state.orgId,
      job_name: 'qbo-connect',
      status: 'failed',
      error: String(err),
      finished_at: new Date().toISOString(),
    });
    return bounce('/invoices?qbo=error');
  }
});
