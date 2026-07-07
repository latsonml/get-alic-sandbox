/**
 * Canonical email template library — the exact default copy from the product
 * spec, editable per org (chase_steps store copies; these are the seeds and
 * the reset-to-default source). renderTemplate fills {merge_variables}.
 */

export interface ChaseTemplateDef {
  position: number;
  delayDays: number; // relative to due date (negative = before)
  tone: 'friendly' | 'firm' | 'final';
  subject: string;
  body: string;
}

export const DEFAULT_CHASE_SEQUENCE: { name: string; description: string; steps: ChaseTemplateDef[] } = {
  name: 'Friendly escalation',
  description: 'Five polite, escalating touches from 3 days before due to 30 days past.',
  steps: [
    {
      position: 1,
      delayDays: -3,
      tone: 'friendly',
      subject: 'Upcoming invoice {invoice_number} — due {due_date}',
      body: `Hi {customer_first_name},

Just a friendly heads-up that invoice {invoice_number} for {amount_due} is due on {due_date}.{payment_line}

If it's already scheduled, no action needed. Thanks as always for your business!

Best,
{sender_name}
{company_name}`,
    },
    {
      position: 2,
      delayDays: 0,
      tone: 'friendly',
      subject: 'Invoice {invoice_number} due today',
      body: `Hi {customer_first_name},

A quick reminder that invoice {invoice_number} for {amount_due} is due today.{payment_line}

If payment is already on its way, please disregard this note. Happy to answer any questions.

Best,
{sender_name}`,
    },
    {
      position: 3,
      delayDays: 7,
      tone: 'firm',
      subject: 'Past due: invoice {invoice_number} ({days_overdue} days)',
      body: `Hi {customer_first_name},

Invoice {invoice_number} for {amount_due} was due on {due_date} and is now {days_overdue} days past due. Could you let me know when we can expect payment?{payment_line}

If there's an issue with the invoice or you'd like to discuss payment timing, I'm glad to work something out.

Thank you,
{sender_name}`,
    },
    {
      position: 4,
      delayDays: 14,
      tone: 'firm',
      subject: 'Second notice — invoice {invoice_number} is {days_overdue} days past due',
      body: `Hi {customer_first_name},

This is a second notice that invoice {invoice_number} for {amount_due} remains unpaid, now {days_overdue} days past its {due_date} due date. Please arrange payment by {requested_date}.{payment_line}

If payment has been sent, please reply with the details so we can reconcile our records.

Regards,
{sender_name}
{company_name}`,
    },
    {
      position: 5,
      delayDays: 30,
      tone: 'final',
      subject: 'Final notice — invoice {invoice_number}',
      body: `Hello {customer_first_name},

Despite prior reminders, invoice {invoice_number} for {amount_due} remains outstanding, {days_overdue} days past due. Please remit payment within 7 days.{payment_line}

If we don't receive payment or hear from you by {final_date}, we'll need to consider further steps, which may include pausing services and referring the balance for collection. We'd much rather resolve this directly — please reach out.

Regards,
{sender_name}
{company_name}`,
    },
  ],
};

export const AP_VENDOR_NOTICE = {
  subject: 'Payment scheduled — invoice {vendor_invoice_number}',
  body: `Hi {vendor_name},

Confirming that payment of {amount} for invoice {vendor_invoice_number} is scheduled for {payment_date}. Please let us know if any details need updating.

Thanks,
{sender_name}, {company_name}`,
};

export const MCA_RECONCILIATION_REQUEST = {
  subject: 'Reconciliation request — {merchant_legal_name} / agreement dated {funded_date}',
  body: `To the Reconciliation Department at {funder_name},

We are writing on behalf of {merchant_legal_name} to request a reconciliation under the Merchant Cash Advance agreement dated {funded_date} (purchase price: {funded_amount}; specified percentage: {specified_percentage}).

Per the reconciliation provision of the agreement{clause_reference}, payments are to reflect {specified_percentage} of the merchant's actual receipts. For the period {period_start} through {period_end}:

- Actual revenue for the period (per bank-transaction analysis): {period_revenue}
- Amount due under the specified percentage ({period_revenue} × {specified_percentage}): {calculated_amount}
- Amount actually debited during the period: {actual_paid}
- Overpayment: {variance}

We therefore request a refund (or account credit) of {variance} to reconcile payments with actual receipts, as provided in the agreement. Supporting transaction detail is available upon request. Please confirm receipt of this request and your expected timeline for the adjustment.

Sincerely,
{sender_name}
{merchant_legal_name}
{sender_email}`,
};

/** Fill {merge_variables}; unknown variables render as empty string. */
export function renderTemplate(template: string, vars: Record<string, string | undefined>): string {
  return template.replace(/\{([a-z0-9_]+)\}/gi, (_m, key: string) => vars[key] ?? '');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Plain-text body → simple styled HTML with the org footer (compliance). */
export function toEmailHtml(body: string, footer: { businessName: string; address?: string }): string {
  const escaped = escapeHtml(body).replace(/\n/g, '<br/>');
  const addressLine = footer.address ? `<br/>${escapeHtml(footer.address)}` : '';
  return `<!doctype html><html><body style="font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; color: #161515; line-height: 1.6; max-width: 560px; margin: 0 auto; padding: 24px 16px;">
<div style="font-size: 15px;">${escaped}</div>
<hr style="border: none; border-top: 1px solid #EEEAEA; margin: 28px 0 12px;"/>
<div style="font-size: 12px; color: #555151;">${escapeHtml(footer.businessName)}${addressLine}</div>
</body></html>`;
}
