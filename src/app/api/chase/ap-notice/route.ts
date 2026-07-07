import { NextRequest, NextResponse } from 'next/server';
import {
  AP_VENDOR_NOTICE,
  renderTemplate,
  toEmailHtml,
} from '../../../../../supabase/functions/_shared/email-templates.ts';
import { createResendProvider, senderFor } from '../../../../../supabase/functions/_shared/email.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';
import { formatDayLong } from '@/lib/format';
import { formatCents } from '@/lib/utils';

/**
 * POST /api/chase/ap-notice { billId } — the A/P push notice: tell the vendor
 * when their payment is scheduled so outflows can be timed deliberately.
 */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg();
  if (error) return error;
  if (!ctx.entitlements.apPush || ctx.entitlements.readOnly) {
    return NextResponse.json({ error: 'not_available' }, { status: 403 });
  }
  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ error: 'resend_not_configured' }, { status: 500 });
  }

  const { billId } = (await request.json().catch(() => ({}))) as { billId?: string };
  if (!billId) return NextResponse.json({ error: 'billId required' }, { status: 400 });

  const admin = createAdminClient();
  const [{ data: bill }, { data: org }, { data: profile }] = await Promise.all([
    admin
      .from('bills')
      .select('id, doc_number, vendor_name, vendor_email, balance_cents, planned_payment_date')
      .eq('id', billId)
      .eq('organization_id', ctx.orgId)
      .single(),
    admin
      .from('organizations')
      .select('name, legal_name, address_line1, city, state, postal_code')
      .eq('id', ctx.orgId)
      .single(),
    admin.from('profiles').select('full_name, email').eq('id', ctx.userId).single(),
  ]);

  if (!bill) return NextResponse.json({ error: 'bill_not_found' }, { status: 404 });
  if (!bill.vendor_email) return NextResponse.json({ error: 'no_vendor_email' }, { status: 409 });
  if (!bill.planned_payment_date) {
    return NextResponse.json({ error: 'no_planned_date' }, { status: 409 });
  }

  const vars = {
    vendor_name: bill.vendor_name,
    vendor_invoice_number: bill.doc_number ?? '',
    amount: formatCents(bill.balance_cents),
    payment_date: formatDayLong(bill.planned_payment_date),
    sender_name: profile?.full_name || org?.name || '',
    company_name: org?.name ?? '',
  };
  const subject = renderTemplate(AP_VENDOR_NOTICE.subject, vars);
  const body = renderTemplate(AP_VENDOR_NOTICE.body, vars);
  const address = [org?.address_line1, org?.city, org?.state, org?.postal_code]
    .filter(Boolean)
    .join(', ');
  const html = toEmailHtml(body, {
    businessName: org?.legal_name || org?.name || '',
    address: address || undefined,
  });

  const provider = createResendProvider(process.env.RESEND_API_KEY);
  const result = await provider.send({
    to: bill.vendor_email,
    from: senderFor(org?.name ?? 'Alic', process.env.RESEND_FALLBACK_FROM ?? 'onboarding@resend.dev'),
    replyTo: profile?.email ?? ctx.email,
    subject,
    html,
    text: body,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? 'send_failed' }, { status: 502 });
  }
  await admin.from('audit_log').insert({
    organization_id: ctx.orgId,
    actor_user_id: ctx.userId,
    action: 'ap_notice.sent',
    target_type: 'bill',
    target_id: billId,
    metadata: { to: bill.vendor_email, message_id: result.messageId },
  });
  return NextResponse.json({ ok: true, messageId: result.messageId });
}
