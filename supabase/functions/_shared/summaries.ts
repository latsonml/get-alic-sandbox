/**
 * heron_summaries maintenance: per-org monthly revenue/expense/net rollups
 * derived from enriched bank_transactions. Transfers are excluded from both
 * sides — moving your own money isn't revenue or expense.
 *
 * Runs in Node (Next routes) and Deno (Edge Functions) against a service-role
 * supabase client.
 */

// deno-lint-ignore-file no-explicit-any
type SupabaseAdmin = any;

export async function recomputeMonthlySummaries(
  admin: SupabaseAdmin,
  orgId: string,
): Promise<number> {
  const { data: txns, error } = await admin
    .from('bank_transactions')
    .select('txn_date, amount_cents, heron_category, is_demo, removed, pending')
    .eq('organization_id', orgId)
    .eq('removed', false);
  if (error) throw new Error(`summaries: ${error.message}`);

  const months = new Map<
    string,
    { revenue: number; expenses: number; categories: Map<string, number>; isDemo: boolean }
  >();

  for (const t of txns ?? []) {
    if (t.pending) continue;
    if (t.heron_category === 'transfer') continue;
    const month = `${t.txn_date.slice(0, 7)}-01`;
    let m = months.get(month);
    if (!m) {
      m = { revenue: 0, expenses: 0, categories: new Map(), isDemo: Boolean(t.is_demo) };
      months.set(month, m);
    }
    m.isDemo = m.isDemo && Boolean(t.is_demo);
    if (t.amount_cents > 0) {
      m.revenue += t.amount_cents;
    } else {
      m.expenses += -t.amount_cents;
      const cat = t.heron_category ?? 'other_expense';
      m.categories.set(cat, (m.categories.get(cat) ?? 0) + -t.amount_cents);
    }
  }

  const rows = Array.from(months.entries()).map(([month, m]) => ({
    organization_id: orgId,
    month,
    revenue_cents: m.revenue,
    expenses_cents: m.expenses,
    net_cents: m.revenue - m.expenses,
    category_totals: Object.fromEntries(m.categories),
    is_demo: m.isDemo,
  }));

  if (rows.length) {
    const { error: upsertError } = await admin
      .from('heron_summaries')
      .upsert(rows, { onConflict: 'organization_id,month' });
    if (upsertError) throw new Error(`summaries upsert: ${upsertError.message}`);
  }
  return rows.length;
}
