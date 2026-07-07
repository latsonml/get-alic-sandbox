import { NextRequest, NextResponse } from 'next/server';
import { canAddMcaPosition } from '@/lib/entitlements';
import { matchFunderDebits } from '../../../../../supabase/functions/_shared/mca-match.ts';
import { reconcilePosition } from '../../../../../supabase/functions/_shared/reconciliation-runner.ts';
import { previousMonthPeriod } from '../../../../../supabase/functions/_shared/reconciliation-engine.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';

/**
 * POST /api/mca/positions — create a position from the (user-confirmed)
 * review screen. Server-enforces the plan limit, auto-matches funder debits,
 * and runs a first reconciliation preview for last month — the "aha".
 */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg();
  if (error) return error;

  const admin = createAdminClient();
  const { count } = await admin
    .from('mca_positions')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', ctx.orgId)
    .neq('status', 'archived');

  const gate = canAddMcaPosition(ctx.entitlements, count ?? 0);
  if (!gate.allowed) {
    return NextResponse.json({ error: gate.reason, upgrade: '/upgrade' }, { status: 402 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const required = ['funder_name', 'funded_amount_cents', 'factor_rate', 'payback_amount_cents', 'specified_percentage', 'funded_date'];
  for (const key of required) {
    if (body[key] == null || body[key] === '') {
      return NextResponse.json({ error: `missing_${key}` }, { status: 400 });
    }
  }

  const { data: position, error: insertError } = await admin
    .from('mca_positions')
    .insert({
      organization_id: ctx.orgId,
      funder_name: body.funder_name,
      funded_amount_cents: body.funded_amount_cents,
      factor_rate: body.factor_rate,
      payback_amount_cents: body.payback_amount_cents,
      specified_percentage: body.specified_percentage,
      funded_date: body.funded_date,
      reconciliation_email: body.reconciliation_email ?? null,
      payment_amount_cents: body.payment_amount_cents ?? null,
      payment_frequency: body.payment_frequency ?? null,
      contract_file_path: body.contract_file_path ?? null,
      extraction: body.extraction ?? null,
      reconciliation_clause_found: body.reconciliation_clause_found ?? null,
      reconciliation_clause_text: body.reconciliation_clause_text ?? null,
      reconciliation_clause_section: body.reconciliation_clause_section ?? null,
      reconciliation_procedure: body.reconciliation_procedure ?? null,
      status: 'active',
      is_demo: false,
    })
    .select('id')
    .single();
  if (insertError || !position) {
    return NextResponse.json({ error: insertError?.message ?? 'insert_failed' }, { status: 500 });
  }

  await admin.from('audit_log').insert({
    organization_id: ctx.orgId,
    actor_user_id: ctx.userId,
    action: 'mca_position.created',
    target_type: 'mca_position',
    target_id: position.id,
    metadata: { funder: body.funder_name },
  });

  // detect funder debits + first reconciliation preview (last full month)
  const match = await matchFunderDebits(admin, ctx.orgId, position.id).catch(() => ({ confirmed: 0, needsReview: 0 }));
  const { start, end } = previousMonthPeriod(new Date().toISOString().slice(0, 10));
  const recon = await reconcilePosition(admin, ctx.orgId, position.id, start, end).catch(() => null);

  return NextResponse.json({
    ok: true,
    positionId: position.id,
    match,
    firstReconciliation: recon && 'reconciliationId' in recon ? recon : null,
  });
}
