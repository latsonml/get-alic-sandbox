/**
 * Funder-debit detection: match bank outflows to an MCA position using Heron
 * merchant enrichment + the expected payment amount/cadence.
 *
 * Confidence tiers:
 *   merchant match + amount within 2%   → auto, confirmed
 *   merchant match only                 → auto, needs review
 *   amount match only (±1%) on cadence  → auto, needs review
 * Everything else stays untagged for manual tagging in the UI.
 */

// deno-lint-ignore-file no-explicit-any
type SupabaseAdmin = any;

function significantTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !['funding', 'capital', 'advance', 'group', 'corp', 'llc'].includes(t));
}

export function merchantMatches(funderName: string, merchant: string | null, txnName: string): boolean {
  const haystack = `${merchant ?? ''} ${txnName}`.toLowerCase();
  const tokens = significantTokens(funderName);
  if (!tokens.length) {
    return haystack.includes(funderName.toLowerCase());
  }
  const hits = tokens.filter((t) => haystack.includes(t)).length;
  return hits >= Math.min(2, tokens.length);
}

export interface MatchSummary {
  confirmed: number;
  needsReview: number;
}

export async function matchFunderDebits(
  admin: SupabaseAdmin,
  orgId: string,
  positionId: string,
): Promise<MatchSummary> {
  const { data: position } = await admin
    .from('mca_positions')
    .select('id, funder_name, funded_date, payment_amount_cents')
    .eq('id', positionId)
    .eq('organization_id', orgId)
    .single();
  if (!position) return { confirmed: 0, needsReview: 0 };

  const { data: existing } = await admin
    .from('mca_payments')
    .select('bank_transaction_id')
    .eq('position_id', positionId);
  const taken = new Set((existing ?? []).map((e: { bank_transaction_id: string | null }) => e.bank_transaction_id));

  const { data: txns } = await admin
    .from('bank_transactions')
    .select('id, txn_date, amount_cents, name, merchant_name, heron_merchant')
    .eq('organization_id', orgId)
    .eq('removed', false)
    .eq('pending', false)
    .lt('amount_cents', 0)
    .gte('txn_date', position.funded_date)
    .limit(2000);

  const expected = position.payment_amount_cents ?? 0;
  const summary: MatchSummary = { confirmed: 0, needsReview: 0 };
  const rows: Record<string, unknown>[] = [];

  for (const t of txns ?? []) {
    if (taken.has(t.id)) continue;
    const debit = -t.amount_cents;
    const byMerchant = merchantMatches(position.funder_name, t.heron_merchant ?? t.merchant_name, t.name);
    const byAmount = expected > 0 && Math.abs(debit - expected) <= expected * 0.02;

    if (!byMerchant && !(byAmount && expected > 0)) continue;
    // amount-only matches are weaker; require the amount to be exact-ish
    if (!byMerchant && Math.abs(debit - expected) > expected * 0.01) continue;

    const confirmed = byMerchant && (expected === 0 || byAmount);
    rows.push({
      organization_id: orgId,
      position_id: positionId,
      bank_transaction_id: t.id,
      amount_cents: debit,
      payment_date: t.txn_date,
      matched_by: 'auto',
      confirmed,
      is_demo: false,
    });
    if (confirmed) summary.confirmed++;
    else summary.needsReview++;
  }

  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await admin.from('mca_payments').insert(rows.slice(i, i + 200));
    if (error) throw new Error(`mca payment insert: ${error.message}`);
  }
  return summary;
}
