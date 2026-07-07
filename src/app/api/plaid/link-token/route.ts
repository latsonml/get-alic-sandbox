import { NextResponse } from 'next/server';
import { createPlaidClient } from '../../../../../supabase/functions/_shared/plaid.ts';
import { requireOrg } from '@/lib/server/require-org';
import { getSyncEnv } from '@/lib/server/plaid-env';

export async function POST() {
  const { ctx, error } = await requireOrg({ requireIntegrations: true });
  if (error) return error;

  const env = getSyncEnv();
  const plaid = createPlaidClient({
    clientId: env.plaidClientId,
    secret: env.plaidSecret,
    env: env.plaidEnv,
  });

  try {
    const { link_token } = await plaid.linkTokenCreate({
      userId: ctx.userId,
      orgName: ctx.orgId,
      webhook: process.env.PLAID_WEBHOOK_URL,
    });
    return NextResponse.json({ link_token });
  } catch (err) {
    console.error('[plaid] link token failed', err);
    return NextResponse.json({ error: 'link_token_failed' }, { status: 502 });
  }
}
