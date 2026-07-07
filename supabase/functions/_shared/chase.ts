/**
 * Chase sequence engine: enrollment scheduling + the due-email processor.
 * The processor runs on a schedule (pg_cron → chase-sender function) and via
 * the manual trigger route. Everything is idempotent: an enrollment advances
 * only after its email is durably logged.
 */

import { renderTemplate, toEmailHtml } from './email-templates.ts';
import { createResendProvider, senderFor } from './email.ts';

// deno-lint-ignore-file no-explicit-any
type SupabaseAdmin = any;

export interface ChaseEnv {
  resendApiKey: string;
  fallbackFrom: string; // e.g. "chase@mail.getalic.com" or full "Name <addr>"
}

/** 9am in the org's local timezone, expressed as a UTC ISO timestamp. */
export function sendAtLocalMorning(dateIso: string, timezone: string): string {
  // Find the UTC offset for that date in the target tz, then shift 9:00 local → UTC.
  const noonUtc = new Date(`${dateIso}T12:00:00Z`);
  const local = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'America/New_York',
    hour: 'numeric',
    hour12: false,
  }).format(noonUtc);
  const offsetHours = 12 - Number(local); // e.g. New York in July: 12 - 8 = 4
  const sendUtcHour = 9 + offsetHours;
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCHours(sendUtcHour, 0, 0, 0);
  return d.toISOString();
}

function centsToUsd(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

function friendlyDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function chaseMergeVars(args: {
  invoice: {
    doc_number: string | null;
    customer_name: string;
    due_date: string | null;
    balance_cents: number;
    payment_link_url: string | null;
  };
  senderName: string;
  companyName: string;
  today: string;
}): Record<string, string> {
  const { invoice, senderName, companyName, today } = args;
  const daysOverdue = invoice.due_date
    ? Math.max(
        0,
        Math.round(
          (new Date(`${today}T00:00:00Z`).getTime() -
            new Date(`${invoice.due_date}T00:00:00Z`).getTime()) /
            86_400_000,
        ),
      )
    : 0;
  const requested = new Date(`${today}T00:00:00Z`);
  requested.setUTCDate(requested.getUTCDate() + 5);
  const final = new Date(`${today}T00:00:00Z`);
  final.setUTCDate(final.getUTCDate() + 7);

  return {
    customer_name: invoice.customer_name,
    customer_first_name: invoice.customer_name.split(' ')[0] ?? invoice.customer_name,
    invoice_number: invoice.doc_number ?? '',
    amount_due: centsToUsd(invoice.balance_cents),
    due_date: friendlyDate(invoice.due_date),
    days_overdue: String(daysOverdue),
    requested_date: friendlyDate(requested.toISOString()),
    final_date: friendlyDate(final.toISOString()),
    payment_link: invoice.payment_link_url ?? '',
    // Every chase email needs a working pay path; when no link exists we
    // degrade to an explicit reply ask instead of a dead {payment_link}.
    payment_line: invoice.payment_link_url
      ? ` You can view and pay it here: ${invoice.payment_link_url}`
      : ' Reply to this email and we’ll arrange payment.',
    sender_name: senderName,
    company_name: companyName,
  };
}

export interface ProcessResult {
  sent: number;
  paused: number;
  completed: number;
  failed: number;
}

export async function processDueEnrollments(
  admin: SupabaseAdmin,
  env: ChaseEnv,
  now = new Date(),
): Promise<ProcessResult> {
  const provider = createResendProvider(env.resendApiKey);
  const result: ProcessResult = { sent: 0, paused: 0, completed: 0, failed: 0 };
  const today = now.toISOString().slice(0, 10);

  const { data: due } = await admin
    .from('chase_enrollments')
    .select(
      `id, organization_id, current_step, next_send_at, sequence_id,
       invoice:invoices (id, doc_number, customer_name, customer_email, due_date, balance_cents, status, payment_link_url),
       sequence:chase_sequences (id, name, direction)`,
    )
    .eq('status', 'active')
    .lte('next_send_at', now.toISOString())
    .limit(100);

  for (const enrollment of due ?? []) {
    const invoice = enrollment.invoice;
    if (!invoice) continue;

    // invoice settled or voided → stop chasing
    if (invoice.status === 'paid' || invoice.status === 'voided' || invoice.balance_cents <= 0) {
      await admin
        .from('chase_enrollments')
        .update({ status: 'paid', completed_at: now.toISOString() })
        .eq('id', enrollment.id);
      result.paused++;
      continue;
    }
    if (!invoice.customer_email) {
      await admin
        .from('chase_enrollments')
        .update({ status: 'paused', paused_at: now.toISOString() })
        .eq('id', enrollment.id);
      result.paused++;
      continue;
    }

    const { data: steps } = await admin
      .from('chase_steps')
      .select('id, position, delay_days, subject_template, body_template')
      .eq('sequence_id', enrollment.sequence_id)
      .order('position');
    const step = (steps ?? []).find(
      (s: { position: number }) => s.position === enrollment.current_step + 1,
    );
    if (!step) {
      await admin
        .from('chase_enrollments')
        .update({ status: 'completed', completed_at: now.toISOString() })
        .eq('id', enrollment.id);
      result.completed++;
      continue;
    }

    const { data: org } = await admin
      .from('organizations')
      .select('name, legal_name, timezone, address_line1, city, state, postal_code')
      .eq('id', enrollment.organization_id)
      .single();
    const { data: ownerMember } = await admin
      .from('organization_members')
      .select('user_id')
      .eq('organization_id', enrollment.organization_id)
      .eq('role', 'owner')
      .limit(1)
      .maybeSingle();
    const { data: ownerProfile } = ownerMember
      ? await admin
          .from('profiles')
          .select('full_name, email')
          .eq('id', ownerMember.user_id)
          .maybeSingle()
      : { data: null };
    const senderName = ownerProfile?.full_name || org?.name || 'Accounts Receivable';
    const replyTo = ownerProfile?.email;
    if (!replyTo) {
      result.failed++;
      await admin.from('job_runs').insert({
        organization_id: enrollment.organization_id,
        job_name: 'chase-sender',
        status: 'failed',
        error: 'no owner email for reply-to',
        payload: { enrollment_id: enrollment.id },
        finished_at: now.toISOString(),
      });
      continue;
    }

    const vars = chaseMergeVars({
      invoice,
      senderName,
      companyName: org?.name ?? '',
      today,
    });
    const subject = renderTemplate(step.subject_template, vars);
    const body = renderTemplate(step.body_template, vars);
    const address = [org?.address_line1, org?.city, org?.state, org?.postal_code]
      .filter(Boolean)
      .join(', ');
    const html = toEmailHtml(body, {
      businessName: org?.legal_name || org?.name || '',
      address: address || undefined,
    });

    const sendResult = await provider.send({
      to: invoice.customer_email,
      from: senderFor(org?.name ?? 'Alic', env.fallbackFrom),
      replyTo,
      subject,
      html,
      text: body,
    });

    await admin.from('chase_emails').insert({
      organization_id: enrollment.organization_id,
      enrollment_id: enrollment.id,
      step_id: step.id,
      resend_message_id: sendResult.messageId,
      to_email: invoice.customer_email,
      reply_to: replyTo,
      subject,
      body_html: html,
      status: sendResult.ok ? 'sent' : 'failed',
      sent_at: sendResult.ok ? now.toISOString() : null,
      error: sendResult.error ?? null,
    });

    if (!sendResult.ok) {
      result.failed++;
      await admin.from('job_runs').insert({
        organization_id: enrollment.organization_id,
        job_name: 'chase-sender',
        status: 'failed',
        error: sendResult.error,
        payload: { enrollment_id: enrollment.id, step: step.position },
        finished_at: now.toISOString(),
      });
      continue;
    }

    // advance: schedule the next step off the invoice due date (org-local 9am)
    const nextStep = (steps ?? []).find(
      (s: { position: number }) => s.position === step.position + 1,
    );
    if (nextStep && invoice.due_date) {
      const dueDate = new Date(`${invoice.due_date}T00:00:00Z`);
      dueDate.setUTCDate(dueDate.getUTCDate() + nextStep.delay_days);
      let nextSendAt = sendAtLocalMorning(
        dueDate.toISOString().slice(0, 10),
        org?.timezone ?? 'America/New_York',
      );
      if (nextSendAt <= now.toISOString()) {
        // already past (late enrollment) — queue for tomorrow morning
        const tomorrow = new Date(now);
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
        nextSendAt = sendAtLocalMorning(
          tomorrow.toISOString().slice(0, 10),
          org?.timezone ?? 'America/New_York',
        );
      }
      await admin
        .from('chase_enrollments')
        .update({ current_step: step.position, next_send_at: nextSendAt })
        .eq('id', enrollment.id);
    } else {
      await admin
        .from('chase_enrollments')
        .update({
          current_step: step.position,
          status: 'completed',
          completed_at: now.toISOString(),
          next_send_at: null,
        })
        .eq('id', enrollment.id);
      result.completed++;
    }
    result.sent++;
  }

  return result;
}
