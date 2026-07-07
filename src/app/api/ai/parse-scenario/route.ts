import { NextRequest, NextResponse } from 'next/server';
import { requireOrg } from '@/lib/server/require-org';

/**
 * POST /api/ai/parse-scenario { description }
 * "Describe your scenario in plain English" → structured scenario items for
 * user confirmation. Env-gated on ANTHROPIC_API_KEY.
 */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg();
  if (error) return error;
  if (!ctx.entitlements.scenarios) {
    return NextResponse.json({ error: 'feature_locked', upgrade: '/upgrade' }, { status: 402 });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'llm_not_configured', hint: 'Set ANTHROPIC_API_KEY to enable plain-English scenarios.' },
      { status: 501 },
    );
  }

  const { description } = (await request.json().catch(() => ({}))) as { description?: string };
  if (!description) return NextResponse.json({ error: 'description required' }, { status: 400 });

  const today = new Date().toISOString().slice(0, 10);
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
      system: `Parse cash-flow what-if scenarios into JSON. Today is ${today}. Output ONLY a JSON object:
{"name": "...", "items": [{"itemType": "delayed_receivable|new_expense|new_hire|financing_draw|cost_cut|one_time_expense|one_time_income", "name": "...", "amountCents": <int|null>, "startDate": "yyyy-mm-dd|null", "endDate": null, "shiftDays": <int|null>, "recurrence": "none|weekly|biweekly|monthly", "params": {}}]}
For financing_draw include params.termMonths and params.aprPercent. For cost_cut percentage use params.percent. Amounts are positive integer cents.`,
      messages: [{ role: 'user', content: description }],
    }),
  });

  if (!res.ok) {
    return NextResponse.json({ error: 'llm_failed' }, { status: 502 });
  }
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  const text = data.content.find((c) => c.type === 'text')?.text ?? '';
  try {
    const parsed = JSON.parse(text.replace(/^```json?\n?|```$/g, ''));
    return NextResponse.json({ ok: true, ...parsed });
  } catch {
    return NextResponse.json({ error: 'parse_failed' }, { status: 502 });
  }
}
