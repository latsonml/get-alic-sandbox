import { NextRequest, NextResponse } from 'next/server';
import { reconcilePosition } from '../../../../../supabase/functions/_shared/reconciliation-runner.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';

/** POST /api/mca/reconcile { positionId, periodStart, periodEnd } — on-demand run. */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg();
  if (error) return error;
  if (!ctx.entitlements.mcaReconciliation || ctx.entitlements.readOnly) {
    return NextResponse.json({ error: 'not_available', upgrade: '/upgrade' }, { status: 402 });
  }

  const { positionId, periodStart, periodEnd } = (await request.json().catch(() => ({}))) as {
    positionId?: string;
    periodStart?: string;
    periodEnd?: string;
  };
  if (!positionId || !periodStart || !periodEnd || periodStart > periodEnd) {
    return NextResponse.json({ error: 'invalid_period' }, { status: 400 });
  }

  const admin = createAdminClient();
  const result = await reconcilePosition(admin, ctx.orgId, positionId, periodStart, periodEnd);
  if ('skipped' in result) {
    return NextResponse.json({ error: result.skipped }, { status: 409 });
  }
  return NextResponse.json({ ok: true, ...result });
}
