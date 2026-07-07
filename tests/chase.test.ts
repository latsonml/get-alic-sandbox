import { describe, expect, it } from 'vitest';
import {
  chaseMergeVars,
  sendAtLocalMorning,
} from '../supabase/functions/_shared/chase.ts';
import {
  DEFAULT_CHASE_SEQUENCE,
  renderTemplate,
  toEmailHtml,
} from '../supabase/functions/_shared/email-templates.ts';
import { senderFor } from '../supabase/functions/_shared/email.ts';

describe('renderTemplate', () => {
  it('fills merge variables and blanks unknowns', () => {
    expect(renderTemplate('Hi {name}, invoice {invoice_number} for {amount_due}', {
      name: 'Sam',
      invoice_number: '1042',
    })).toBe('Hi Sam, invoice 1042 for ');
  });
});

describe('default chase sequence (spec copy)', () => {
  it('ships five steps at −3, 0, +7, +14, +30', () => {
    expect(DEFAULT_CHASE_SEQUENCE.steps.map((s) => s.delayDays)).toEqual([-3, 0, 7, 14, 30]);
  });

  it('escalates tone: friendly → firm → final', () => {
    expect(DEFAULT_CHASE_SEQUENCE.steps.map((s) => s.tone)).toEqual([
      'friendly',
      'friendly',
      'firm',
      'firm',
      'final',
    ]);
  });

  it('every step references the invoice and amount', () => {
    for (const step of DEFAULT_CHASE_SEQUENCE.steps) {
      expect(step.subject).toContain('{invoice_number}');
      expect(step.body).toContain('{amount_due}');
    }
  });
});

describe('chaseMergeVars', () => {
  const invoice = {
    doc_number: '1042',
    customer_name: 'Blue Bottle Distribution',
    due_date: '2026-06-04',
    balance_cents: 1850000,
    payment_link_url: 'https://pay.example.com/x',
  };

  it('computes overdue days and formats money', () => {
    const vars = chaseMergeVars({
      invoice,
      senderName: 'Jordan',
      companyName: 'Harbor & Main',
      today: '2026-07-06',
    });
    expect(vars.days_overdue).toBe('32');
    expect(vars.amount_due).toBe('$18,500.00');
    expect(vars.customer_first_name).toBe('Blue');
    expect(vars.payment_line).toContain('https://pay.example.com/x');
  });

  it('degrades gracefully with no payment link — no dead {payment_link}', () => {
    const vars = chaseMergeVars({
      invoice: { ...invoice, payment_link_url: null },
      senderName: 'Jordan',
      companyName: 'Harbor & Main',
      today: '2026-07-06',
    });
    expect(vars.payment_line).toContain('Reply to this email');
    const rendered = renderTemplate(DEFAULT_CHASE_SEQUENCE.steps[0].body, vars);
    expect(rendered).not.toContain('{payment');
  });

  it('not-yet-due invoices report zero days overdue', () => {
    const vars = chaseMergeVars({
      invoice: { ...invoice, due_date: '2026-07-20' },
      senderName: 'J',
      companyName: 'C',
      today: '2026-07-06',
    });
    expect(vars.days_overdue).toBe('0');
  });
});

describe('sendAtLocalMorning', () => {
  it('9am New York in July is 13:00 UTC', () => {
    expect(sendAtLocalMorning('2026-07-10', 'America/New_York')).toBe('2026-07-10T13:00:00.000Z');
  });

  it('9am Los Angeles in July is 16:00 UTC', () => {
    expect(sendAtLocalMorning('2026-07-10', 'America/Los_Angeles')).toBe('2026-07-10T16:00:00.000Z');
  });

  it('9am New York in January (no DST) is 14:00 UTC', () => {
    expect(sendAtLocalMorning('2026-01-10', 'America/New_York')).toBe('2026-01-10T14:00:00.000Z');
  });
});

describe('email plumbing', () => {
  it('senderFor builds the shared-domain identity with the org display name', () => {
    expect(senderFor('Harbor & Main Coffee', 'chase@mail.getalic.com')).toBe(
      'Harbor & Main Coffee via Alic <chase@mail.getalic.com>',
    );
    expect(senderFor('X', 'Alic <onboarding@resend.dev>')).toBe('X via Alic <onboarding@resend.dev>');
  });

  it('toEmailHtml escapes content and includes the business footer', () => {
    const html = toEmailHtml('Hi <script>alert(1)</script>', {
      businessName: 'Harbor & Main LLC',
      address: '12 Pier St, Portland, ME',
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Harbor &amp; Main LLC');
    expect(html).toContain('12 Pier St');
  });
});
