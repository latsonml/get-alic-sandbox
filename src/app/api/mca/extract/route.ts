import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';

/**
 * POST /api/mca/extract { path } — contract already uploaded to the
 * `contracts` bucket at <orgId>/…; runs Claude document extraction with
 * per-field confidence + reconciliation-clause detection. Env-gated:
 * without ANTHROPIC_API_KEY returns 501 and the UI falls back to manual entry
 * (the review screen is the same either way).
 */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg();
  if (error) return error;
  if (!ctx.entitlements.mcaReconciliation) {
    return NextResponse.json({ error: 'feature_locked', upgrade: '/upgrade' }, { status: 402 });
  }

  const { path } = (await request.json().catch(() => ({}))) as { path?: string };
  if (!path || !path.startsWith(`${ctx.orgId}/`)) {
    return NextResponse.json({ error: 'invalid_path' }, { status: 400 });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'llm_not_configured', hint: 'Set ANTHROPIC_API_KEY to enable extraction — enter the terms manually below.' },
      { status: 501 },
    );
  }

  const admin = createAdminClient();
  const { data: file, error: dlError } = await admin.storage.from('contracts').download(path);
  if (dlError || !file) {
    return NextResponse.json({ error: 'file_not_found' }, { status: 404 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const isPdf = path.toLowerCase().endsWith('.pdf');
  const mediaType = isPdf
    ? 'application/pdf'
    : path.toLowerCase().endsWith('.png')
      ? 'image/png'
      : 'image/jpeg';

  const contentBlock = isPdf
    ? { type: 'document', source: { type: 'base64', media_type: mediaType, data: bytes.toString('base64') } }
    : { type: 'image', source: { type: 'base64', media_type: mediaType, data: bytes.toString('base64') } };

  const t0 = Date.now();
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 2048,
      system: `You extract terms from Merchant Cash Advance agreements. Return ONLY JSON:
{
 "funder_name": {"value": string|null, "confidence": 0..1},
 "funded_amount_cents": {"value": int|null, "confidence": 0..1},
 "factor_rate": {"value": number|null, "confidence": 0..1},
 "payback_amount_cents": {"value": int|null, "confidence": 0..1},
 "specified_percentage": {"value": number|null (fraction, e.g. 0.12), "confidence": 0..1},
 "funded_date": {"value": "yyyy-mm-dd"|null, "confidence": 0..1},
 "reconciliation_email": {"value": string|null, "confidence": 0..1},
 "payment_amount_cents": {"value": int|null, "confidence": 0..1},
 "payment_frequency": {"value": "daily"|"weekly"|null, "confidence": 0..1},
 "reconciliation_clause": {"found": boolean, "quoted_text": string|null, "section": string|null, "procedure": string|null}
}
Money in integer cents. Confidence reflects how explicit the document is. For the reconciliation clause, quote the EXACT text of any reconciliation/true-up provision.`,
      messages: [
        {
          role: 'user',
          content: [
            contentBlock,
            { type: 'text', text: 'Extract the MCA terms and reconciliation clause from this agreement.' },
          ],
        },
      ],
    }),
  });

  await admin.from('external_api_logs').insert({
    organization_id: ctx.orgId,
    provider: 'anthropic',
    endpoint: '/v1/messages (extract)',
    ok: res.ok,
    status_code: res.status,
    duration_ms: Date.now() - t0,
  });

  if (!res.ok) {
    return NextResponse.json({ error: 'extraction_failed' }, { status: 502 });
  }
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  const text = data.content.find((c) => c.type === 'text')?.text ?? '';
  try {
    const extraction = JSON.parse(text.replace(/^```json?\n?|```$/g, ''));
    await admin.from('audit_log').insert({
      organization_id: ctx.orgId,
      actor_user_id: ctx.userId,
      action: 'contract.extracted',
      target_type: 'storage_object',
      target_id: path,
    });
    return NextResponse.json({ ok: true, extraction });
  } catch {
    return NextResponse.json({ error: 'parse_failed' }, { status: 502 });
  }
}
