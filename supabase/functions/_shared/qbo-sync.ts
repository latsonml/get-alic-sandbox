/**
 * QuickBooks invoice + bill sync. One implementation for the qbo-callback
 * Edge Function, the manual sync route, and the scheduled refresh job.
 * Backfill policy per spec: all open invoices/bills + 12 months of closed.
 * Token refresh persists the rotated refresh token immediately (Intuit
 * rotates refresh tokens — losing one means re-auth).
 */

import {
  exchangeAuthCode as _exchangeAuthCode, // re-exported for callers
  qboQuery,
  refreshTokens,
  type QboBill,
  type QboConfig,
  type QboInvoice,
  type QboTokens,
} from './qbo.ts';
import { decryptJson, encryptJson } from './crypto.ts';

export { qboAuthUrl } from './qbo.ts';
export const exchangeAuthCode = _exchangeAuthCode;

// deno-lint-ignore-file no-explicit-any
type SupabaseAdmin = any;

export interface QboSyncEnv {
  qbo: QboConfig;
  credentialsKey: string;
}

interface IntegrationRow {
  id: string;
  organization_id: string;
  external_id: string; // realm id
}

function toCents(amount: number | undefined): number {
  return Math.round((amount ?? 0) * 100);
}

function invoiceStatus(inv: QboInvoice): 'open' | 'partially_paid' | 'paid' {
  const balance = inv.Balance ?? 0;
  const total = inv.TotalAmt ?? 0;
  if (balance <= 0) return 'paid';
  if (balance < total) return 'partially_paid';
  return 'open';
}

async function getFreshTokens(
  admin: SupabaseAdmin,
  env: QboSyncEnv,
  integrationId: string,
): Promise<QboTokens> {
  const { data: cred } = await admin
    .from('integration_credentials')
    .select('encrypted_payload')
    .eq('integration_id', integrationId)
    .single();
  if (!cred) throw new Error('missing QBO credentials');
  let tokens = await decryptJson<QboTokens>(cred.encrypted_payload, env.credentialsKey);

  if (tokens.expires_at < Date.now()) {
    tokens = await refreshTokens(env.qbo, tokens.refresh_token);
    await saveTokens(admin, env, integrationId, tokens);
  }
  return tokens;
}

export async function saveTokens(
  admin: SupabaseAdmin,
  env: QboSyncEnv,
  integrationId: string,
  tokens: QboTokens,
): Promise<void> {
  const encrypted = await encryptJson(tokens, env.credentialsKey);
  const { error } = await admin
    .from('integration_credentials')
    .upsert({ integration_id: integrationId, encrypted_payload: encrypted }, { onConflict: 'integration_id' });
  if (error) throw new Error(`token save: ${error.message}`);
}

export interface QboSyncResult {
  invoices: number;
  bills: number;
}

export async function syncQbo(
  admin: SupabaseAdmin,
  env: QboSyncEnv,
  integration: IntegrationRow,
): Promise<QboSyncResult> {
  const realmId = integration.external_id;
  const orgId = integration.organization_id;

  let tokens: QboTokens;
  try {
    tokens = await getFreshTokens(admin, env, integration.id);
  } catch (err) {
    await admin
      .from('integrations')
      .update({ status: 'reauth_required', last_error: { message: String(err) } })
      .eq('id', integration.id);
    throw err;
  }

  const cutoff = new Date();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  const cutoffIso = cutoff.toISOString().slice(0, 10);

  const t0 = Date.now();
  const [openInvoices, closedInvoices, openBills, closedBills] = await Promise.all([
    qboQuery<QboInvoice>(env.qbo, realmId, tokens.access_token, "select * from Invoice where Balance != '0' maxresults 1000"),
    qboQuery<QboInvoice>(
      env.qbo,
      realmId,
      tokens.access_token,
      `select * from Invoice where Balance = '0' and TxnDate >= '${cutoffIso}' maxresults 1000`,
    ),
    qboQuery<QboBill>(env.qbo, realmId, tokens.access_token, "select * from Bill where Balance != '0' maxresults 1000"),
    qboQuery<QboBill>(
      env.qbo,
      realmId,
      tokens.access_token,
      `select * from Bill where Balance = '0' and TxnDate >= '${cutoffIso}' maxresults 1000`,
    ),
  ]);
  await admin.from('external_api_logs').insert({
    organization_id: orgId,
    provider: 'quickbooks',
    endpoint: '/query invoices+bills',
    ok: true,
    duration_ms: Date.now() - t0,
  });

  const invoiceRows = [...openInvoices, ...closedInvoices].map((inv) => {
    const status = invoiceStatus(inv);
    return {
      organization_id: orgId,
      qbo_id: inv.Id,
      doc_number: inv.DocNumber ?? inv.Id,
      customer_ref: inv.CustomerRef?.value ?? null,
      customer_name: inv.CustomerRef?.name ?? 'Customer',
      customer_email: inv.BillEmail?.Address ?? null,
      issue_date: inv.TxnDate ?? null,
      due_date: inv.DueDate ?? null,
      amount_cents: toCents(inv.TotalAmt),
      balance_cents: toCents(inv.Balance),
      status,
      paid_at: status === 'paid' ? (inv.MetaData?.LastUpdatedTime ?? null) : null,
      payment_link_url: inv.InvoiceLink ?? null,
      raw: inv as unknown as Record<string, unknown>,
      is_demo: false,
    };
  });

  const billRows = [...openBills, ...closedBills].map((bill) => ({
    organization_id: orgId,
    qbo_id: bill.Id,
    doc_number: bill.DocNumber ?? bill.Id,
    vendor_ref: bill.VendorRef?.value ?? null,
    vendor_name: bill.VendorRef?.name ?? 'Vendor',
    issue_date: bill.TxnDate ?? null,
    due_date: bill.DueDate ?? null,
    amount_cents: toCents(bill.TotalAmt),
    balance_cents: toCents(bill.Balance),
    status: (bill.Balance ?? 0) <= 0 ? 'paid' : 'open',
    raw: bill as unknown as Record<string, unknown>,
    is_demo: false,
  }));

  for (let i = 0; i < invoiceRows.length; i += 200) {
    const { error } = await admin
      .from('invoices')
      .upsert(invoiceRows.slice(i, i + 200), { onConflict: 'organization_id,qbo_id' });
    if (error) throw new Error(`invoice upsert: ${error.message}`);
  }
  for (let i = 0; i < billRows.length; i += 200) {
    const { error } = await admin
      .from('bills')
      .upsert(billRows.slice(i, i + 200), { onConflict: 'organization_id,qbo_id' });
    if (error) throw new Error(`bill upsert: ${error.message}`);
  }

  await admin
    .from('integrations')
    .update({ status: 'connected', last_synced_at: new Date().toISOString(), last_error: null })
    .eq('id', integration.id);

  // paid invoices pause their active chase enrollments automatically
  const paidQboIds = invoiceRows.filter((r) => r.status === 'paid').map((r) => r.qbo_id);
  if (paidQboIds.length) {
    const { data: paidInvoices } = await admin
      .from('invoices')
      .select('id')
      .eq('organization_id', orgId)
      .in('qbo_id', paidQboIds);
    if (paidInvoices?.length) {
      await admin
        .from('chase_enrollments')
        .update({ status: 'paid', completed_at: new Date().toISOString() })
        .eq('organization_id', orgId)
        .eq('status', 'active')
        .in('invoice_id', paidInvoices.map((i: { id: string }) => i.id));
    }
  }

  return { invoices: invoiceRows.length, bills: billRows.length };
}
