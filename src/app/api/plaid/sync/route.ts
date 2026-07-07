import { NextResponse } from 'next/server';
import { syncPlaidItem } from '../../../../../supabase/functions/_shared/plaid-sync.ts';
import { recomputeForecast } from '../../../../../supabase/functions/_shared/forecast.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';
import { getSyncEnv } from '@/lib/server/plaid-env';

/** POST /api/plaid/sync — the "Sync now" button. */
export async function POST() {
  const { ctx, error } = await requireOrg({ requireIntegrations: true });
  if (error) return error;

  const admin = createAdminClient();
  const { data: integrations } = await admin
    .from('integrations')
    .select('id, organization_id, external_id, sync_cursor')
    .eq('organization_id', ctx.orgId)
    .eq('provider', 'plaid')
    .eq('status', 'connected');

  if (!integrations?.length) {
    return NextResponse.json({ error: 'no_plaid_integration' }, { status: 404 });
  }

  const env = getSyncEnv();
  const totals = { added: 0, modified: 0, removed: 0 };
  try {
    for (const integration of integrations) {
      const r = await syncPlaidItem(admin, env, integration);
      totals.added += r.added;
      totals.modified += r.modified;
      totals.removed += r.removed;
    }
    await recomputeForecast(admin, ctx.orgId).catch((e) =>
      console.error('[forecast] post-sync recompute failed', e),
    );
    return NextResponse.json({ ok: true, ...totals });
  } catch (err) {
    console.error('[plaid] manual sync failed', err);
    return NextResponse.json({ error: 'sync_failed' }, { status: 502 });
  }
}
