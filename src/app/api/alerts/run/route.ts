import { NextResponse } from 'next/server';
import { recomputeForecast } from '../../../../../supabase/functions/_shared/forecast.ts';
import { runAlertsForOrg } from '../../../../../supabase/functions/_shared/alerts.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';

/** POST /api/alerts/run — recompute the forecast and evaluate thresholds now. */
export async function POST() {
  const { ctx, error } = await requireOrg({ requireAdmin: true });
  if (error) return error;

  const admin = createAdminClient();
  try {
    await recomputeForecast(admin, ctx.orgId);
    const result = await runAlertsForOrg(
      admin,
      {
        resendApiKey: process.env.RESEND_API_KEY || undefined,
        fallbackFrom: process.env.RESEND_FALLBACK_FROM ?? 'onboarding@resend.dev',
        appUrl: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
      },
      ctx.orgId,
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('[alerts] run failed', err);
    return NextResponse.json({ error: 'alerts_failed' }, { status: 500 });
  }
}
