/**
 * QuickBooks Online client — fetch-based, Node + Deno. Sandbox/production is
 * env-driven (QBO_ENV); production requires Intuit app review (see README).
 */

export interface QboConfig {
  clientId: string;
  clientSecret: string;
  env: string; // sandbox | production
  redirectUri: string;
}

export interface QboTokens {
  access_token: string;
  refresh_token: string;
  /** epoch ms when the access token expires */
  expires_at: number;
}

export interface QboInvoice {
  Id: string;
  DocNumber?: string;
  CustomerRef?: { value: string; name?: string };
  TxnDate?: string;
  DueDate?: string;
  TotalAmt?: number;
  Balance?: number;
  BillEmail?: { Address?: string };
  InvoiceLink?: string;
  PrivateNote?: string;
  MetaData?: { LastUpdatedTime?: string };
}

export interface QboBill {
  Id: string;
  DocNumber?: string;
  VendorRef?: { value: string; name?: string };
  TxnDate?: string;
  DueDate?: string;
  TotalAmt?: number;
  Balance?: number;
  MetaData?: { LastUpdatedTime?: string };
}

const AUTH_BASE = 'https://appcenter.intuit.com/connect/oauth2';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';

export function qboApiBase(env: string): string {
  return env === 'production'
    ? 'https://quickbooks.api.intuit.com'
    : 'https://sandbox-quickbooks.api.intuit.com';
}

export function qboAuthUrl(config: QboConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    scope: 'com.intuit.quickbooks.accounting',
    redirect_uri: config.redirectUri,
    state,
  });
  return `${AUTH_BASE}?${params}`;
}

async function tokenRequest(config: QboConfig, body: URLSearchParams): Promise<QboTokens> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
      authorization: `Basic ${btoa(`${config.clientId}:${config.clientSecret}`)}`,
    },
    body,
  });
  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!res.ok || !json.access_token || !json.refresh_token) {
    throw new Error(`QBO token exchange failed: ${res.status} ${json.error ?? ''}`);
  }
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: Date.now() + (json.expires_in ?? 3600) * 1000 - 60_000,
  };
}

export function exchangeAuthCode(config: QboConfig, code: string): Promise<QboTokens> {
  return tokenRequest(
    config,
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: config.redirectUri,
    }),
  );
}

export function refreshTokens(config: QboConfig, refreshToken: string): Promise<QboTokens> {
  return tokenRequest(
    config,
    new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
  );
}

export async function qboQuery<T>(
  config: QboConfig,
  realmId: string,
  accessToken: string,
  query: string,
): Promise<T[]> {
  const url = `${qboApiBase(config.env)}/v3/company/${realmId}/query?query=${encodeURIComponent(query)}&minorversion=73`;
  const res = await fetch(url, {
    headers: { accept: 'application/json', authorization: `Bearer ${accessToken}` },
  });
  const json = (await res.json().catch(() => ({}))) as {
    QueryResponse?: Record<string, T[]>;
    Fault?: { Error?: { Message?: string; code?: string }[] };
  };
  if (!res.ok) {
    const detail = json.Fault?.Error?.[0];
    const err = new Error(`QBO query failed: ${res.status} ${detail?.Message ?? ''}`);
    (err as Error & { status: number }).status = res.status;
    throw err;
  }
  const qr = json.QueryResponse ?? {};
  const key = Object.keys(qr).find((k) => Array.isArray(qr[k]));
  return key ? qr[key] : [];
}
