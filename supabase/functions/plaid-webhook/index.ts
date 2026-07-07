/**
 * Plaid webhook — /functions/v1/plaid-webhook
 * Verifies the Plaid-Verification JWT (ES256, key fetched from Plaid and
 * cached), then routes TRANSACTIONS webhooks into the shared sync module.
 * Sync is idempotent, so unknown/duplicate webhooks are safe no-ops.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { createPlaidClient } from '../_shared/plaid.ts';
import { syncPlaidItem, type SyncEnv } from '../_shared/plaid-sync.ts';
import { recomputeForecast } from '../_shared/forecast.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const env: SyncEnv = {
  plaidClientId: Deno.env.get('PLAID_CLIENT_ID') ?? '',
  plaidSecret: Deno.env.get('PLAID_SECRET') ?? '',
  plaidEnv: Deno.env.get('PLAID_ENV') ?? 'sandbox',
  heronApiKey: Deno.env.get('HERON_API_KEY') ?? undefined,
  credentialsKey: Deno.env.get('CREDENTIALS_ENCRYPTION_KEY') ?? '',
};

const plaid = createPlaidClient({
  clientId: env.plaidClientId,
  secret: env.plaidSecret,
  env: env.plaidEnv,
});

// ── Plaid JWT verification (ES256 over the raw body hash) ───────────────────

const keyCache = new Map<string, CryptoKey>();

function b64urlToBytes(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function getVerificationKey(kid: string): Promise<CryptoKey | null> {
  const cached = keyCache.get(kid);
  if (cached) return cached;
  try {
    const { key } = await plaid.webhookVerificationKeyGet(kid);
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      key as JsonWebKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    keyCache.set(kid, cryptoKey);
    return cryptoKey;
  } catch {
    return null;
  }
}

async function verifyPlaidJwt(jwt: string | null, rawBody: string): Promise<boolean> {
  if (!jwt) return false;
  const parts = jwt.split('.');
  if (parts.length !== 3) return false;
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: { iat?: number; request_body_sha256?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(headerB64)));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(payloadB64)));
  } catch {
    return false;
  }
  if (header.alg !== 'ES256' || !header.kid) return false;

  const key = await getVerificationKey(header.kid);
  if (!key) return false;

  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    b64urlToBytes(sigB64).buffer as ArrayBuffer,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  if (!valid) return false;

  if (!payload.iat || Math.abs(Date.now() / 1000 - payload.iat) > 300) return false;

  const bodyHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawBody));
  const bodyHex = Array.from(new Uint8Array(bodyHash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return bodyHex === payload.request_body_sha256;
}

// ── Handler ──────────────────────────────────────────────────────────────────

const SYNC_CODES = new Set([
  'SYNC_UPDATES_AVAILABLE',
  'INITIAL_UPDATE',
  'HISTORICAL_UPDATE',
  'DEFAULT_UPDATE',
  'TRANSACTIONS_REMOVED',
]);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const rawBody = await req.text();

  const verified = await verifyPlaidJwt(req.headers.get('plaid-verification'), rawBody);
  if (!verified) return new Response('invalid signature', { status: 401 });

  let event: { webhook_type?: string; webhook_code?: string; item_id?: string };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response('invalid payload', { status: 400 });
  }

  if (event.webhook_type !== 'TRANSACTIONS' || !event.item_id || !SYNC_CODES.has(event.webhook_code ?? '')) {
    return Response.json({ received: true, ignored: true });
  }

  const { data: integration } = await admin
    .from('integrations')
    .select('id, organization_id, external_id, sync_cursor')
    .eq('provider', 'plaid')
    .eq('external_id', event.item_id)
    .maybeSingle();
  if (!integration) return Response.json({ received: true, unknown_item: true });

  const { data: job } = await admin
    .from('job_runs')
    .insert({
      organization_id: integration.organization_id,
      job_name: 'plaid-sync',
      status: 'running',
      payload: { item_id: event.item_id, webhook_code: event.webhook_code },
    })
    .select('id')
    .single();

  try {
    const result = await syncPlaidItem(admin, env, integration);
    await recomputeForecast(admin, integration.organization_id).catch((e) =>
      console.error('post-sync forecast recompute failed', e),
    );
    await admin
      .from('job_runs')
      .update({
        status: 'success',
        finished_at: new Date().toISOString(),
        payload: { item_id: event.item_id, webhook_code: event.webhook_code, ...result },
      })
      .eq('id', job!.id);
    return Response.json({ received: true, ...result });
  } catch (err) {
    await admin
      .from('job_runs')
      .update({ status: 'failed', error: String(err), finished_at: new Date().toISOString() })
      .eq('id', job!.id);
    await admin
      .from('integrations')
      .update({ status: 'error', last_error: { message: String(err) } })
      .eq('id', integration.id);
    await admin.from('notifications').insert({
      organization_id: integration.organization_id,
      notif_type: 'sync_failed',
      title: 'Bank sync failed',
      body: 'The latest transaction sync hit an error. It will retry automatically; check Settings → System health if it persists.',
      link: '/settings/failures',
    });
    return new Response('sync failed', { status: 500 });
  }
});
