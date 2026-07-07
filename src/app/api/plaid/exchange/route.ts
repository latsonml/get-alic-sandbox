import { NextRequest, NextResponse } from 'next/server';
import { createPlaidClient } from '../../../../../supabase/functions/_shared/plaid.ts';
import { encryptJson } from '../../../../../supabase/functions/_shared/crypto.ts';
import { syncPlaidItem } from '../../../../../supabase/functions/_shared/plaid-sync.ts';
import { recomputeForecast } from '../../../../../supabase/functions/_shared/forecast.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';
import { getSyncEnv } from '@/lib/server/plaid-env';

/**
 * POST /api/plaid/exchange { public_token }
 * Completes Plaid Link: exchanges the token, stores encrypted credentials
 * (service-role-only table), registers the integration, and runs the initial
 * 24-month sync + Heron enrichment inline.
 */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg({ requireIntegrations: true });
  if (error) return error;

  const { public_token } = (await request.json().catch(() => ({}))) as { public_token?: string };
  if (!public_token) {
    return NextResponse.json({ error: 'public_token required' }, { status: 400 });
  }

  const env = getSyncEnv();
  const plaid = createPlaidClient({
    clientId: env.plaidClientId,
    secret: env.plaidSecret,
    env: env.plaidEnv,
  });
  const admin = createAdminClient();

  try {
    const { access_token, item_id } = await plaid.itemPublicTokenExchange(public_token);

    const { data: integration, error: integError } = await admin
      .from('integrations')
      .upsert(
        {
          organization_id: ctx.orgId,
          provider: 'plaid',
          external_id: item_id,
          status: 'connected',
          settings: { linked_by: ctx.userId },
        },
        { onConflict: 'organization_id,provider,external_id' },
      )
      .select('id, organization_id, external_id, sync_cursor')
      .single();
    if (integError || !integration) throw new Error(integError?.message ?? 'integration upsert failed');

    const encrypted = await encryptJson({ access_token }, env.credentialsKey);
    const { error: credError } = await admin.from('integration_credentials').upsert(
      { integration_id: integration.id, encrypted_payload: encrypted },
      { onConflict: 'integration_id' },
    );
    if (credError) throw new Error(credError.message);

    const result = await syncPlaidItem(admin, env, integration);
    await recomputeForecast(admin, ctx.orgId).catch((e) =>
      console.error('[forecast] post-connect recompute failed', e),
    );

    await admin.from('audit_log').insert({
      organization_id: ctx.orgId,
      actor_user_id: ctx.userId,
      action: 'integration.connected',
      target_type: 'integration',
      target_id: integration.id,
      metadata: { provider: 'plaid', ...result },
    });
    await admin.from('notifications').insert({
      organization_id: ctx.orgId,
      notif_type: 'integration_connected',
      title: 'Bank account connected',
      body: `${result.added} transactions imported. Your forecast now runs on live data.`,
      link: '/accounts',
    });

    const { data: org } = await admin
      .from('organizations')
      .select('demo_mode')
      .eq('id', ctx.orgId)
      .single();

    return NextResponse.json({
      ok: true,
      ...result,
      orgId: ctx.orgId,
      demoDataPresent: Boolean(org?.demo_mode),
    });
  } catch (err) {
    console.error('[plaid] exchange failed', err);
    await admin.from('job_runs').insert({
      organization_id: ctx.orgId,
      job_name: 'plaid-connect',
      status: 'failed',
      error: String(err),
      finished_at: new Date().toISOString(),
    });
    return NextResponse.json({ error: 'exchange_failed' }, { status: 502 });
  }
}
