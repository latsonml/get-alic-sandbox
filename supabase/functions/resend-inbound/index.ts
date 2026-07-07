/**
 * Resend inbound webhook — reply detection for chase-pause logic.
 * Configure in Resend: webhook → email.received (inbound domain) pointing
 * here. Signature: Resend signs webhooks with Svix headers; we verify the
 * svix-signature HMAC with RESEND_WEBHOOK_SECRET when configured (falls back
 * to rejecting everything if the secret is absent — the manual "mark as
 * replied" button is the always-available fallback).
 */

import { createClient } from 'npm:@supabase/supabase-js@2';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const WEBHOOK_SECRET = Deno.env.get('RESEND_WEBHOOK_SECRET') ?? '';

async function verifySvix(req: Request, rawBody: string): Promise<boolean> {
  if (!WEBHOOK_SECRET) return false;
  const id = req.headers.get('svix-id');
  const timestamp = req.headers.get('svix-timestamp');
  const signatures = req.headers.get('svix-signature');
  if (!id || !timestamp || !signatures) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const secretBytes = Uint8Array.from(
    atob(WEBHOOK_SECRET.replace(/^whsec_/, '')),
    (c) => c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`),
  );
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return signatures.split(' ').some((sig) => {
    const [, value] = sig.split(',');
    return value === expected;
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const rawBody = await req.text();

  if (!(await verifySvix(req, rawBody))) {
    return new Response('invalid signature', { status: 401 });
  }

  let event: {
    type?: string;
    data?: { from?: string; to?: string[]; subject?: string };
  };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response('invalid payload', { status: 400 });
  }
  if (event.type !== 'email.received') return Response.json({ received: true, ignored: true });

  const fromEmail = event.data?.from?.match(/<?([^\s<>]+@[^\s<>]+)>?$/)?.[1]?.toLowerCase();
  if (!fromEmail) return Response.json({ received: true, ignored: true });

  // Match the reply to the most recent chase email sent to this address.
  const { data: lastEmail } = await admin
    .from('chase_emails')
    .select('id, enrollment_id, organization_id')
    .ilike('to_email', fromEmail)
    .order('sent_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!lastEmail) return Response.json({ received: true, unmatched: true });

  const now = new Date().toISOString();
  await admin.from('chase_emails').update({ status: 'replied', replied_at: now }).eq('id', lastEmail.id);
  await admin
    .from('chase_enrollments')
    .update({ status: 'replied', replied_at: now })
    .eq('id', lastEmail.enrollment_id)
    .eq('status', 'active');
  await admin.from('notifications').insert({
    organization_id: lastEmail.organization_id,
    notif_type: 'chase_reply',
    title: 'A customer replied to a chase email',
    body: `${fromEmail} responded — the sequence is paused. The reply is in your inbox.`,
    link: '/invoices',
  });

  return Response.json({ received: true, matched: true });
});
