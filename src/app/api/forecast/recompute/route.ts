import { NextResponse } from 'next/server';
import { recomputeForecast } from '../../../../../supabase/functions/_shared/forecast.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';

/** POST /api/forecast/recompute — manual re-run (also fires after syncs). */
export async function POST() {
  const { ctx, error } = await requireOrg();
  if (error) return error;
  if (!ctx.entitlements.forecasting) {
    return NextResponse.json({ error: 'feature_locked', upgrade: '/upgrade' }, { status: 402 });
  }

  const admin = createAdminClient();
  try {
    const result = await recomputeForecast(admin, ctx.orgId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('[forecast] recompute failed', err);
    await admin.from('job_runs').insert({
      organization_id: ctx.orgId,
      job_name: 'forecast-recompute',
      status: 'failed',
      error: String(err),
      finished_at: new Date().toISOString(),
    });
    return NextResponse.json({ error: 'recompute_failed' }, { status: 500 });
  }
}
