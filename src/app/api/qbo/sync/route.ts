import { NextResponse } from 'next/server';
import { syncQbo } from '../../../../../supabase/functions/_shared/qbo-sync.ts';
import { recomputeForecast } from '../../../../../supabase/functions/_shared/forecast.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';

/** POST /api/qbo/sync — manual "Sync now" for invoices and bills. */
export async function POST() {
  const { ctx, error } = await requireOrg({ requireIntegrations: true });
  if (error) return error;

  const admin = createAdminClient();
  const { data: integration } = await admin
    .from('integrations')
    .select('id, organization_id, external_id, status')
    .eq('organization_id', ctx.orgId)
    .eq('provider', 'quickbooks')
    .maybeSingle();

  if (!integration) {
    return NextResponse.json({ error: 'no_qbo_integration' }, { status: 404 });
  }

  try {
    const result = await syncQbo(
      admin,
      {
        qbo: {
          clientId: process.env.QBO_CLIENT_ID!,
          clientSecret: process.env.QBO_CLIENT_SECRET!,
          env: process.env.QBO_ENV ?? 'sandbox',
          redirectUri: process.env.QBO_REDIRECT_URI!,
        },
        credentialsKey: process.env.CREDENTIALS_ENCRYPTION_KEY!,
      },
      integration,
    );
    await recomputeForecast(admin, ctx.orgId).catch(() => {});
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('[qbo] sync failed', err);
    return NextResponse.json(
      { error: 'sync_failed', reauth: String(err).includes('token') },
      { status: 502 },
    );
  }
}
