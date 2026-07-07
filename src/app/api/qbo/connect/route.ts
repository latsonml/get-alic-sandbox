import { NextResponse } from 'next/server';
import { qboAuthUrl } from '../../../../../supabase/functions/_shared/qbo.ts';
import { signState } from '../../../../../supabase/functions/_shared/signed-state.ts';
import { requireOrg } from '@/lib/server/require-org';

/** GET /api/qbo/connect — redirects to the Intuit consent screen. */
export async function GET() {
  const { ctx, error } = await requireOrg({ requireIntegrations: true, requireAdmin: true });
  if (error) return error;

  const config = {
    clientId: process.env.QBO_CLIENT_ID!,
    clientSecret: process.env.QBO_CLIENT_SECRET!,
    env: process.env.QBO_ENV ?? 'sandbox',
    redirectUri: process.env.QBO_REDIRECT_URI!,
  };
  if (!config.clientId || !config.redirectUri) {
    return NextResponse.json({ error: 'qbo_not_configured' }, { status: 500 });
  }

  const state = await signState(
    { orgId: ctx.orgId, userId: ctx.userId },
    process.env.CREDENTIALS_ENCRYPTION_KEY!,
  );
  return NextResponse.redirect(qboAuthUrl(config, state));
}
