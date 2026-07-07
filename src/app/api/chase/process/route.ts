import { NextResponse } from 'next/server';
import { processDueEnrollments } from '../../../../../supabase/functions/_shared/chase.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';

/**
 * POST /api/chase/process — manual trigger of the due-email processor (the
 * scheduled chase-sender function does the same thing on cron).
 */
export async function POST() {
  const { ctx, error } = await requireOrg({ requireAdmin: true });
  if (error) return error;
  if (!ctx.entitlements.arChase || ctx.entitlements.readOnly) {
    return NextResponse.json({ error: 'not_available' }, { status: 403 });
  }
  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ error: 'resend_not_configured' }, { status: 500 });
  }

  const admin = createAdminClient();
  const result = await processDueEnrollments(admin, {
    resendApiKey: process.env.RESEND_API_KEY,
    fallbackFrom: process.env.RESEND_FALLBACK_FROM ?? 'onboarding@resend.dev',
  });
  return NextResponse.json({ ok: true, ...result });
}
