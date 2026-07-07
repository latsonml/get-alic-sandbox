/**
 * Plaid transaction sync — the one implementation, imported by the
 * plaid-webhook Edge Function (Deno) and the Next.js connect/sync routes
 * (Node). Idempotent: progress is a Plaid cursor stored on the integration
 * row; every upsert is keyed by (organization_id, plaid_transaction_id).
 */

import { createPlaidClient, type PlaidClient, type PlaidTransaction } from './plaid.ts';
import { createHeronClient } from './heron.ts';
import { categorize, cleanMerchant } from './categorize.ts';
import { decryptJson } from './crypto.ts';
import { recomputeMonthlySummaries } from './summaries.ts';

// deno-lint-ignore-file no-explicit-any
type SupabaseAdmin = any;

export interface SyncEnv {
  plaidClientId: string;
  plaidSecret: string;
  plaidEnv: string;
  heronApiKey?: string;
  credentialsKey: string;
}

export interface SyncResult {
  added: number;
  modified: number;
  removed: number;
  heronPushed: boolean;
}

interface IntegrationRow {
  id: string;
  organization_id: string;
  external_id: string;
  sync_cursor: string | null;
}

function mapTransaction(orgId: string, accountId: string, t: PlaidTransaction) {
  const amountCents = -Math.round(t.amount * 100); // ours: positive = inflow
  const provisional = categorize(t.name, t.merchant_name, amountCents);
  return {
    organization_id: orgId,
    bank_account_id: accountId,
    plaid_transaction_id: t.transaction_id,
    amount_cents: amountCents,
    currency: t.iso_currency_code ?? 'USD',
    txn_date: t.date,
    name: t.name,
    merchant_name: t.merchant_name ?? cleanMerchant(t.name),
    pending: t.pending,
    removed: false,
    heron_category: provisional.category,
    heron_merchant: provisional.merchant,
    heron_confidence: provisional.confidence,
    raw: t as unknown as Record<string, unknown>,
    is_demo: false,
  };
}

async function logApiCall(
  admin: SupabaseAdmin,
  orgId: string,
  provider: string,
  endpoint: string,
  ok: boolean,
  startedAt: number,
  error?: string,
) {
  await admin.from('external_api_logs').insert({
    organization_id: orgId,
    provider,
    endpoint,
    ok,
    duration_ms: Date.now() - startedAt,
    error: error ?? null,
  });
}

export async function syncPlaidItem(
  admin: SupabaseAdmin,
  env: SyncEnv,
  integration: IntegrationRow,
): Promise<SyncResult> {
  const plaid: PlaidClient = createPlaidClient({
    clientId: env.plaidClientId,
    secret: env.plaidSecret,
    env: env.plaidEnv,
  });

  const { data: cred, error: credError } = await admin
    .from('integration_credentials')
    .select('encrypted_payload')
    .eq('integration_id', integration.id)
    .single();
  if (credError || !cred) throw new Error('missing Plaid credentials for integration');
  const { access_token } = await decryptJson<{ access_token: string }>(
    cred.encrypted_payload,
    env.credentialsKey,
  );

  // account map (also refresh balances while we're here)
  const t0 = Date.now();
  const { accounts } = await plaid.accountsBalanceGet(access_token);
  await logApiCall(admin, integration.organization_id, 'plaid', '/accounts/balance/get', true, t0);

  const accountIdMap = new Map<string, string>();
  for (const a of accounts) {
    const { data: row } = await admin
      .from('bank_accounts')
      .upsert(
        {
          organization_id: integration.organization_id,
          integration_id: integration.id,
          plaid_account_id: a.account_id,
          name: a.name,
          official_name: a.official_name,
          mask: a.mask,
          account_type: a.type,
          account_subtype: a.subtype,
          current_balance_cents:
            a.balances.current != null ? Math.round(a.balances.current * 100) : null,
          available_balance_cents:
            a.balances.available != null ? Math.round(a.balances.available * 100) : null,
          currency: a.balances.iso_currency_code ?? 'USD',
          balance_as_of: new Date().toISOString(),
          is_active: true,
          is_demo: false,
        },
        { onConflict: 'organization_id,plaid_account_id' },
      )
      .select('id')
      .single();
    if (row) accountIdMap.set(a.account_id, row.id);
  }

  // cursor loop
  let cursor = integration.sync_cursor;
  let added = 0;
  let modified = 0;
  let removed = 0;
  const newRows: ReturnType<typeof mapTransaction>[] = [];

  for (;;) {
    const t1 = Date.now();
    const page = await plaid.transactionsSync(access_token, cursor);
    await logApiCall(admin, integration.organization_id, 'plaid', '/transactions/sync', true, t1);

    for (const t of [...page.added, ...page.modified]) {
      const accountId = accountIdMap.get(t.account_id);
      if (!accountId) continue;
      newRows.push(mapTransaction(integration.organization_id, accountId, t));
    }
    added += page.added.length;
    modified += page.modified.length;

    if (page.removed.length) {
      const ids = page.removed.map((r) => r.transaction_id);
      await admin
        .from('bank_transactions')
        .update({ removed: true })
        .eq('organization_id', integration.organization_id)
        .in('plaid_transaction_id', ids);
      removed += ids.length;
    }

    cursor = page.next_cursor;
    if (!page.has_more) break;
  }

  // upsert in chunks (payload size safety)
  for (let i = 0; i < newRows.length; i += 200) {
    const chunk = newRows.slice(i, i + 200);
    const { error } = await admin
      .from('bank_transactions')
      .upsert(chunk, { onConflict: 'organization_id,plaid_transaction_id' });
    if (error) throw new Error(`transaction upsert: ${error.message}`);
  }

  await admin
    .from('integrations')
    .update({
      sync_cursor: cursor,
      status: 'connected',
      last_synced_at: new Date().toISOString(),
      last_error: null,
    })
    .eq('id', integration.id);

  // Heron enrichment: push new settled transactions, then attempt an
  // immediate pull; the heron-webhook applies later-arriving enrichment too.
  let heronPushed = false;
  if (env.heronApiKey && newRows.length) {
    heronPushed = await pushToHeron(admin, env, integration.organization_id, newRows);
  }

  await recomputeMonthlySummaries(admin, integration.organization_id);
  return { added, modified, removed, heronPushed };
}

async function pushToHeron(
  admin: SupabaseAdmin,
  env: SyncEnv,
  orgId: string,
  rows: {
    plaid_transaction_id: string;
    bank_account_id: string;
    amount_cents: number;
    currency: string;
    name: string;
    txn_date: string;
    pending: boolean;
  }[],
): Promise<boolean> {
  const heron = createHeronClient({ apiKey: env.heronApiKey! });
  const settled = rows.filter((r) => !r.pending);
  if (!settled.length) return false;
  const t0 = Date.now();
  try {
    await heron.ensureEndUser(orgId, orgId);
    const res = await heron.pushTransactions(
      orgId,
      settled.map((r) => ({
        reference_id: r.plaid_transaction_id,
        account_id: r.bank_account_id,
        amount: r.amount_cents / 100, // Heron: dollars, negative = outflow
        currency: r.currency || 'USD',
        description: r.name,
        date: r.txn_date,
      })),
    );
    await logApiCall(admin, orgId, 'heron', '/transactions', res.ok, t0, res.ok ? undefined : `status ${res.status}`);
    if (!res.ok) return false;
    // brief settle, then pull whatever's already enriched
    await new Promise((r) => setTimeout(r, 1500));
    await applyHeronEnrichment(admin, env, orgId);
    return true;
  } catch (err) {
    await logApiCall(admin, orgId, 'heron', '/transactions', false, t0, String(err));
    return false;
  }
}

/** Pull enriched transactions from Heron and overwrite provisional values. */
export async function applyHeronEnrichment(
  admin: SupabaseAdmin,
  env: SyncEnv,
  orgId: string,
): Promise<number> {
  if (!env.heronApiKey) return 0;
  const heron = createHeronClient({ apiKey: env.heronApiKey });
  const t0 = Date.now();
  const res = await heron.getEnrichedTransactions(orgId);
  await logApiCall(admin, orgId, 'heron', '/transactions (pull)', res.ok, t0, res.ok ? undefined : `status ${res.status}`);
  if (!res.ok || !res.data?.transactions) return 0;

  let applied = 0;
  for (const t of res.data.transactions) {
    if (!t.reference_id) continue;
    const category = t.categories?.[0];
    const merchant = t.merchant?.name ?? null;
    if (!category?.label && !merchant) continue;
    const { error } = await admin
      .from('bank_transactions')
      .update({
        ...(category?.label ? { heron_category: category.label } : {}),
        ...(merchant ? { heron_merchant: merchant } : {}),
        heron_confidence: category?.confidence ?? 0.9,
        ...(t.is_recurring != null ? { heron_is_recurring: t.is_recurring } : {}),
        ...(t.recurrence_group_id ? { heron_recurring_group: t.recurrence_group_id } : {}),
      })
      .eq('organization_id', orgId)
      .eq('plaid_transaction_id', t.reference_id);
    if (!error) applied++;
  }
  if (applied) await recomputeMonthlySummaries(admin, orgId);
  return applied;
}
