/**
 * Reconciliation runner: monthly per active position (1st of month, via
 * daily-jobs) and on-demand for custom periods. Creates draft reconciliations
 * — refund emails are always previewed and approved by the user unless
 * auto-send is enabled later.
 */

import { previousMonthPeriod, reconcile } from './reconciliation-engine.ts';

// deno-lint-ignore-file no-explicit-any
type SupabaseAdmin = any;

export async function reconcilePosition(
  admin: SupabaseAdmin,
  orgId: string,
  positionId: string,
  periodStart: string,
  periodEnd: string,
): Promise<{ reconciliationId: string; varianceCents: number } | { skipped: string }> {
  const { data: position } = await admin
    .from('mca_positions')
    .select('id, funded_date, specified_percentage, funder_name, reconciliation_clause_found')
    .eq('id', positionId)
    .eq('organization_id', orgId)
    .single();
  if (!position) return { skipped: 'position_not_found' };
  if (position.funded_date > periodEnd) return { skipped: 'period_before_funding' };

  // one reconciliation per position+period
  const { data: existing } = await admin
    .from('reconciliations')
    .select('id')
    .eq('position_id', positionId)
    .eq('period_start', periodStart > position.funded_date ? periodStart : position.funded_date)
    .eq('period_end', periodEnd)
    .maybeSingle();
  if (existing) return { skipped: 'already_exists' };

  const [{ data: summaries }, { data: payments }] = await Promise.all([
    admin
      .from('heron_summaries')
      .select('month, revenue_cents')
      .eq('organization_id', orgId)
      .gte('month', `${periodStart.slice(0, 7)}-01`)
      .lte('month', periodEnd),
    admin
      .from('mca_payments')
      .select('payment_date, amount_cents')
      .eq('position_id', positionId)
      .eq('confirmed', true)
      .gte('payment_date', periodStart)
      .lte('payment_date', periodEnd),
  ]);

  if (!summaries?.length) return { skipped: 'no_revenue_data' };

  const result = reconcile({
    periodStart,
    periodEnd,
    fundedDate: position.funded_date,
    specifiedPercentage: Number(position.specified_percentage),
    monthlyRevenue: summaries.map((s: { month: string; revenue_cents: number }) => ({
      month: s.month,
      revenueCents: s.revenue_cents,
    })),
    payments: (payments ?? []).map((p: { payment_date: string; amount_cents: number }) => ({
      date: p.payment_date,
      amountCents: p.amount_cents,
    })),
  });

  const { data: recon, error } = await admin
    .from('reconciliations')
    .insert({
      organization_id: orgId,
      position_id: positionId,
      period_start: result.periodStart,
      period_end: result.periodEnd,
      revenue_cents: result.revenueCents,
      calculated_owed_cents: result.calculatedOwedCents,
      actual_paid_cents: result.actualPaidCents,
      variance_cents: result.varianceCents,
      methodology: result.methodology,
      status: 'draft',
    })
    .select('id')
    .single();
  if (error) throw new Error(`reconciliation insert: ${error.message}`);

  if (result.varianceCents > 0) {
    const overpaid = (result.varianceCents / 100).toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD',
    });
    await admin.from('notifications').insert({
      organization_id: orgId,
      notif_type: 'reconciliation_ready',
      title: `Reconciliation ready — you overpaid ${overpaid}`,
      body: position.reconciliation_clause_found
        ? `${position.funder_name} debited more than the specified percentage of your actual receipts. Review the draft refund request.`
        : `${position.funder_name} debited more than the specified percentage — but no reconciliation clause was detected in the contract. Review before requesting anything.`,
      link: '/advances',
    });
  }

  return { reconciliationId: recon.id, varianceCents: result.varianceCents };
}

/** Monthly pass (1st of month): previous full month for every active position. */
export async function runMonthlyReconciliations(
  admin: SupabaseAdmin,
  orgId: string,
  todayIso = new Date().toISOString().slice(0, 10),
): Promise<number> {
  const { data: positions } = await admin
    .from('mca_positions')
    .select('id')
    .eq('organization_id', orgId)
    .eq('status', 'active')
    .eq('is_demo', false);
  if (!positions?.length) return 0;

  const { start, end } = previousMonthPeriod(todayIso);
  let created = 0;
  for (const position of positions) {
    const result = await reconcilePosition(admin, orgId, position.id, start, end);
    if ('reconciliationId' in result) created++;
  }
  return created;
}
