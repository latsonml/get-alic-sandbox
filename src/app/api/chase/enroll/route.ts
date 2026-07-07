import { NextRequest, NextResponse } from 'next/server';
import { requireOrg } from '@/lib/server/require-org';
import { ensureDefaultSequence, enrollInvoice } from '@/lib/server/chase';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** POST /api/chase/enroll { invoiceId, sequenceId? } — start chasing an invoice. */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg();
  if (error) return error;
  if (!ctx.entitlements.arChase) {
    return NextResponse.json({ error: 'feature_locked', upgrade: '/upgrade' }, { status: 402 });
  }
  if (ctx.entitlements.readOnly) {
    return NextResponse.json({ error: 'read_only' }, { status: 403 });
  }

  const { invoiceId, sequenceId } = (await request.json().catch(() => ({}))) as {
    invoiceId?: string;
    sequenceId?: string;
  };
  if (!invoiceId) return NextResponse.json({ error: 'invoiceId required' }, { status: 400 });

  const supabase = await createClient();
  const { data: org } = await supabase
    .from('organizations')
    .select('timezone')
    .eq('id', ctx.orgId)
    .single();

  const seqId = sequenceId ?? (await ensureDefaultSequence(ctx.orgId));
  const result = await enrollInvoice(ctx.orgId, invoiceId, seqId, org?.timezone ?? 'America/New_York');

  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: 409 });
  }

  const admin = createAdminClient();
  await admin.from('audit_log').insert({
    organization_id: ctx.orgId,
    actor_user_id: ctx.userId,
    action: 'chase.enrolled',
    target_type: 'invoice',
    target_id: invoiceId,
    metadata: result,
  });

  return NextResponse.json({ ok: true, ...result });
}
