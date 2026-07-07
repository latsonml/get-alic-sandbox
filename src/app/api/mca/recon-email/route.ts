import { NextRequest, NextResponse } from 'next/server';
import {
  MCA_RECONCILIATION_REQUEST,
  renderTemplate,
  toEmailHtml,
} from '../../../../../supabase/functions/_shared/email-templates.ts';
import { createResendProvider, senderFor } from '../../../../../supabase/functions/_shared/email.ts';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';
import { formatDayLong } from '@/lib/format';
import { formatCents } from '@/lib/utils';

/**
 * POST /api/mca/recon-email
 *   { reconciliationId }                      → rendered preview
 *   { reconciliationId, send: true, subject?, body? } → actually send
 *
 * Hard rule from the spec: no reconciliation clause detected → no refund
 * request. The preview/approve step is mandatory (auto-send is a later,
 * opt-in setting).
 */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg();
  if (error) return error;
  if (!ctx.entitlements.mcaReconciliation || ctx.entitlements.readOnly) {
    return NextResponse.json({ error: 'not_available' }, { status: 402 });
  }

  const { reconciliationId, send, subject: editedSubject, body: editedBody } = (await request
    .json()
    .catch(() => ({}))) as {
    reconciliationId?: string;
    send?: boolean;
    subject?: string;
    body?: string;
  };
  if (!reconciliationId) {
    return NextResponse.json({ error: 'reconciliationId required' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: recon } = await admin
    .from('reconciliations')
    .select('*, position:mca_positions(*)')
    .eq('id', reconciliationId)
    .eq('organization_id', ctx.orgId)
    .single();
  if (!recon || !recon.position) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  const position = recon.position;

  if (!position.reconciliation_clause_found) {
    return NextResponse.json(
      { error: 'no_reconciliation_clause', hint: 'No reconciliation right detected — review the contract before requesting a refund.' },
      { status: 409 },
    );
  }
  if (recon.variance_cents <= 0) {
    return NextResponse.json({ error: 'no_overpayment' }, { status: 409 });
  }
  if (!position.reconciliation_email) {
    return NextResponse.json({ error: 'no_reconciliation_email' }, { status: 409 });
  }

  const [{ data: org }, { data: profile }] = await Promise.all([
    admin
      .from('organizations')
      .select('name, legal_name, address_line1, city, state, postal_code')
      .eq('id', ctx.orgId)
      .single(),
    admin.from('profiles').select('full_name, email').eq('id', ctx.userId).single(),
  ]);

  const pct = `${(Number(position.specified_percentage) * 100).toFixed(1)}%`;
  const clauseRef = position.reconciliation_clause_section
    ? ` (${position.reconciliation_clause_section}: “${(position.reconciliation_clause_text ?? '').slice(0, 220)}${(position.reconciliation_clause_text ?? '').length > 220 ? '…' : ''}”)`
    : '';
  const vars = {
    merchant_legal_name: org?.legal_name || org?.name || '',
    funder_name: position.funder_name,
    funded_date: formatDayLong(position.funded_date),
    funded_amount: formatCents(position.funded_amount_cents),
    specified_percentage: pct,
    clause_reference: clauseRef,
    period_start: formatDayLong(recon.period_start),
    period_end: formatDayLong(recon.period_end),
    period_revenue: formatCents(recon.revenue_cents),
    calculated_amount: formatCents(recon.calculated_owed_cents),
    actual_paid: formatCents(recon.actual_paid_cents),
    variance: formatCents(recon.variance_cents),
    sender_name: profile?.full_name || '',
    sender_email: profile?.email || ctx.email,
  };

  const subject = editedSubject ?? renderTemplate(MCA_RECONCILIATION_REQUEST.subject, vars);
  const body = editedBody ?? renderTemplate(MCA_RECONCILIATION_REQUEST.body, vars);

  if (!send) {
    return NextResponse.json({
      ok: true,
      preview: { to: position.reconciliation_email, subject, body },
      methodology: recon.methodology,
    });
  }

  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ error: 'resend_not_configured' }, { status: 500 });
  }
  const address = [org?.address_line1, org?.city, org?.state, org?.postal_code]
    .filter(Boolean)
    .join(', ');
  const html = toEmailHtml(body, {
    businessName: org?.legal_name || org?.name || '',
    address: address || undefined,
  });
  const provider = createResendProvider(process.env.RESEND_API_KEY);
  const result = await provider.send({
    to: position.reconciliation_email,
    from: senderFor(org?.name ?? 'Alic', process.env.RESEND_FALLBACK_FROM ?? 'onboarding@resend.dev'),
    replyTo: profile?.email ?? ctx.email,
    subject,
    html,
    text: body,
  });

  const followupDue = new Date();
  followupDue.setUTCDate(followupDue.getUTCDate() + 14); // clause procedure: 10 business days

  await admin.from('reconciliation_emails').insert({
    organization_id: ctx.orgId,
    reconciliation_id: reconciliationId,
    resend_message_id: result.messageId,
    sent_to: position.reconciliation_email,
    reply_to: profile?.email ?? ctx.email,
    subject,
    body_html: html,
    status: result.ok ? 'sent' : 'failed',
    sent_at: result.ok ? new Date().toISOString() : null,
    followup_due_at: result.ok ? followupDue.toISOString() : null,
    error: result.error ?? null,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? 'send_failed' }, { status: 502 });
  }

  await admin.from('reconciliations').update({ status: 'sent' }).eq('id', reconciliationId);
  await admin.from('audit_log').insert({
    organization_id: ctx.orgId,
    actor_user_id: ctx.userId,
    action: 'reconciliation.email_sent',
    target_type: 'reconciliation',
    target_id: reconciliationId,
    metadata: { to: position.reconciliation_email, variance_cents: recon.variance_cents },
  });

  return NextResponse.json({ ok: true, messageId: result.messageId });
}
