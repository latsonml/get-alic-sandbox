import { NextRequest, NextResponse } from 'next/server';
import { requireOrg } from '@/lib/server/require-org';

/**
 * POST /api/ai/draft-email { context, tone } — "draft this email for me".
 * Personalizes the canonical templates via Claude rather than writing from
 * scratch (keeps tone/structure consistent). Env-gated on ANTHROPIC_API_KEY;
 * without a key the UI falls back to the template copy.
 */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg();
  if (error) return error;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'llm_not_configured', hint: 'Set ANTHROPIC_API_KEY to enable AI drafting.' },
      { status: 501 },
    );
  }

  const { baseSubject, baseBody, tone, situation } = (await request.json().catch(() => ({}))) as {
    baseSubject?: string;
    baseBody?: string;
    tone?: 'friendly' | 'firm' | 'final';
    situation?: string;
  };
  if (!baseBody) return NextResponse.json({ error: 'baseBody required' }, { status: 400 });

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      system:
        'You personalize accounts-receivable email templates for small businesses. Keep the structure and merge variables (like {invoice_number}) EXACTLY as-is, adjust only tone and phrasing. Business correspondence: plain-spoken, professional, never threatening. Return JSON: {"subject": "...", "body": "..."}.',
      messages: [
        {
          role: 'user',
          content: `Tone: ${tone ?? 'friendly'}\nSituation: ${situation ?? 'standard reminder'}\n\nTemplate subject: ${baseSubject ?? ''}\nTemplate body:\n${baseBody}`,
        },
      ],
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error('[ai] draft failed', res.status, detail.slice(0, 300));
    return NextResponse.json({ error: 'llm_failed' }, { status: 502 });
  }
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  const text = data.content.find((c) => c.type === 'text')?.text ?? '';
  try {
    const parsed = JSON.parse(text.replace(/^```json?\n?|```$/g, ''));
    return NextResponse.json({ ok: true, subject: parsed.subject, body: parsed.body, orgId: ctx.orgId });
  } catch {
    return NextResponse.json({ ok: true, subject: baseSubject, body: text, orgId: ctx.orgId });
  }
}
