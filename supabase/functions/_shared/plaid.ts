/**
 * Minimal fetch-based Plaid client — no SDK, so the same file runs in Next.js
 * (Node) and Supabase Edge Functions (Deno). Sandbox/production is purely
 * config (PLAID_ENV), per the provider-progression convention.
 */

export interface PlaidConfig {
  clientId: string;
  secret: string;
  env: string; // sandbox | development | production
}

export interface PlaidAccount {
  account_id: string;
  name: string;
  official_name: string | null;
  mask: string | null;
  type: string;
  subtype: string | null;
  balances: { current: number | null; available: number | null; iso_currency_code: string | null };
}

export interface PlaidTransaction {
  transaction_id: string;
  account_id: string;
  amount: number; // Plaid: positive = money OUT of the account
  iso_currency_code: string | null;
  date: string;
  name: string;
  merchant_name: string | null;
  pending: boolean;
  personal_finance_category?: { primary: string; detailed: string } | null;
}

export interface TransactionsSyncResponse {
  added: PlaidTransaction[];
  modified: PlaidTransaction[];
  removed: { transaction_id: string }[];
  next_cursor: string;
  has_more: boolean;
}

export class PlaidError extends Error {
  constructor(
    public status: number,
    public body: Record<string, unknown>,
  ) {
    super(`Plaid ${status}: ${body?.error_code ?? 'unknown'} ${body?.error_message ?? ''}`);
  }
}

export function createPlaidClient(config: PlaidConfig) {
  const base = `https://${config.env}.plaid.com`;

  async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_id: config.clientId,
        secret: config.secret,
        ...body,
      }),
    });
    const json = (await res.json()) as Record<string, unknown>;
    if (!res.ok) throw new PlaidError(res.status, json);
    return json as T;
  }

  return {
    post,
    linkTokenCreate: (args: {
      userId: string;
      orgName: string;
      webhook?: string;
    }) =>
      post<{ link_token: string; expiration: string }>('/link/token/create', {
        user: { client_user_id: args.userId },
        client_name: 'Alic',
        products: ['transactions'],
        transactions: { days_requested: 730 }, // 24 months where available
        country_codes: ['US'],
        language: 'en',
        ...(args.webhook ? { webhook: args.webhook } : {}),
      }),
    itemPublicTokenExchange: (publicToken: string) =>
      post<{ access_token: string; item_id: string }>('/item/public_token/exchange', {
        public_token: publicToken,
      }),
    accountsGet: (accessToken: string) =>
      post<{ accounts: PlaidAccount[] }>('/accounts/get', { access_token: accessToken }),
    accountsBalanceGet: (accessToken: string) =>
      post<{ accounts: PlaidAccount[] }>('/accounts/balance/get', { access_token: accessToken }),
    transactionsSync: (accessToken: string, cursor?: string | null) =>
      post<TransactionsSyncResponse>('/transactions/sync', {
        access_token: accessToken,
        ...(cursor ? { cursor } : {}),
        count: 500,
      }),
    webhookVerificationKeyGet: (keyId: string) =>
      post<{ key: Record<string, unknown> }>('/webhook_verification_key/get', {
        key_id: keyId,
      }),
    // sandbox-only helpers (used by verification scripts)
    sandboxPublicTokenCreate: (institutionId = 'ins_109508', webhook?: string) =>
      post<{ public_token: string }>('/sandbox/public_token/create', {
        institution_id: institutionId,
        initial_products: ['transactions'],
        ...(webhook ? { options: { webhook } } : {}),
      }),
    sandboxFireWebhook: (accessToken: string, code = 'SYNC_UPDATES_AVAILABLE') =>
      post<{ webhook_fired: boolean }>('/sandbox/item/fire_webhook', {
        access_token: accessToken,
        webhook_code: code,
      }),
  };
}

export type PlaidClient = ReturnType<typeof createPlaidClient>;
