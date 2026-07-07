/**
 * Heron Data webhook — /functions/v1/heron-webhook
 * HMAC-SHA256 verified with HERON_SIGNING_SECRET. When Heron finishes
 * processing an end user's transactions, we pull the enriched results and
 * overwrite our provisional categorization, then rebuild monthly summaries.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { applyHeronEnrichment, type SyncEnv } from '../_shared/plaid-sync.ts';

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

const SIGNING_SECRET = Deno.env.get('HERON_SIGNING_SECRET') ?? '';

async function hmacHex(message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SIGNING_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifySignature(req: Request, rawBody: string): Promise<boolean> {
  if (!SIGNING_SECRET) return false;
  const header =
    req.headers.get('heron-signature') ??
    req.headers.get('x-heron-signature') ??
    req.headers.get('x-heron-webhook-signature');
  if (!header) return false;
  const expected = await hmacHex(rawBody);
  // header may be plain hex or "sha256=<hex>"
  const provided = header.startsWith('sha256=') ? header.slice(7) : header;
  return timingSafeEqual(expected, provided.toLowerCase());
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const rawBody = await req.text();

  if (!(await verifySignature(req, rawBody))) {
    return new Response('invalid signature', { status: 401 });
  }

  let event: { topic?: string; event?: string; data?: { end_user_id?: string; heron_id?: string } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response('invalid payload', { status: 400 });
  }

  // Heron end users are keyed by our org id (heron_id).
  const orgId = event.data?.heron_id ?? event.data?.end_user_id;
  if (!orgId) return Response.json({ received: true, ignored: true });

  const { data: org } = await admin.from('organizations').select('id').eq('id', orgId).maybeSingle();
  if (!org) return Response.json({ received: true, unknown_org: true });

  try {
    const applied = await applyHeronEnrichment(admin, env, orgId);
    return Response.json({ received: true, applied });
  } catch (err) {
    await admin.from('job_runs').insert({
      organization_id: orgId,
      job_name: 'heron-enrichment',
      status: 'failed',
      error: String(err),
      finished_at: new Date().toISOString(),
    });
    return new Response('enrichment failed', { status: 500 });
  }
});
