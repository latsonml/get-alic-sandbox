import { DEFAULT_CHASE_SEQUENCE } from '../../../supabase/functions/_shared/email-templates.ts';
import { sendAtLocalMorning } from '../../../supabase/functions/_shared/chase.ts';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Ensure the org has the default chase sequence (created lazily from the
 * canonical template library). Returns the sequence id.
 */
export async function ensureDefaultSequence(orgId: string): Promise<string> {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from('chase_sequences')
    .select('id')
    .eq('organization_id', orgId)
    .eq('direction', 'ar')
    .eq('is_default', true)
    .maybeSingle();
  if (existing) return existing.id;

  const { data: sequence, error } = await admin
    .from('chase_sequences')
    .insert({
      organization_id: orgId,
      name: DEFAULT_CHASE_SEQUENCE.name,
      description: DEFAULT_CHASE_SEQUENCE.description,
      direction: 'ar',
      is_default: true,
    })
    .select('id')
    .single();
  if (error || !sequence) throw new Error(error?.message ?? 'sequence create failed');

  const { error: stepsError } = await admin.from('chase_steps').insert(
    DEFAULT_CHASE_SEQUENCE.steps.map((s) => ({
      sequence_id: sequence.id,
      organization_id: orgId,
      position: s.position,
      delay_days: s.delayDays,
      tone: s.tone,
      subject_template: s.subject,
      body_template: s.body,
    })),
  );
  if (stepsError) {
    // don't leave an empty default sequence behind
    await admin.from('chase_sequences').delete().eq('id', sequence.id);
    throw new Error(`default sequence steps: ${stepsError.message}`);
  }
  return sequence.id;
}

/**
 * Enroll an invoice: pick the first step whose send date is still in the
 * future (skipping steps the calendar has already passed), scheduled at 9am
 * in the org's timezone.
 */
export async function enrollInvoice(
  orgId: string,
  invoiceId: string,
  sequenceId: string,
  timezone: string,
): Promise<{ nextSendAt: string; startStep: number } | { error: string }> {
  const admin = createAdminClient();
  const [{ data: invoice }, { data: steps }] = await Promise.all([
    admin
      .from('invoices')
      .select('id, due_date, status, balance_cents')
      .eq('id', invoiceId)
      .eq('organization_id', orgId)
      .single(),
    admin.from('chase_steps').select('position, delay_days').eq('sequence_id', sequenceId).order('position'),
  ]);
  if (!invoice) return { error: 'invoice_not_found' };
  if (invoice.status === 'paid' || invoice.balance_cents <= 0) return { error: 'already_paid' };
  if (!invoice.due_date) return { error: 'no_due_date' };
  if (!steps?.length) return { error: 'no_steps' };

  const now = new Date();
  let chosen: { position: number; sendAt: string } | null = null;
  for (const step of steps) {
    const d = new Date(`${invoice.due_date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + step.delay_days);
    const sendAt = sendAtLocalMorning(d.toISOString().slice(0, 10), timezone);
    if (sendAt > now.toISOString()) {
      chosen = { position: step.position, sendAt };
      break;
    }
  }
  if (!chosen) {
    // every step is in the past (very overdue invoice) — send the final step tomorrow
    const tomorrow = new Date(now);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    chosen = {
      position: steps[steps.length - 1].position,
      sendAt: sendAtLocalMorning(tomorrow.toISOString().slice(0, 10), timezone),
    };
  }

  const { error } = await admin.from('chase_enrollments').insert({
    organization_id: orgId,
    sequence_id: sequenceId,
    invoice_id: invoiceId,
    status: 'active',
    current_step: chosen.position - 1,
    next_send_at: chosen.sendAt,
  });
  if (error) {
    return { error: error.message.includes('uq_active_enrollment') ? 'already_enrolled' : error.message };
  }
  return { nextSendAt: chosen.sendAt, startStep: chosen.position };
}
