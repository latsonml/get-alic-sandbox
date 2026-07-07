'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { FileUp, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { formatCents, cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SuccessCheck } from '@/components/motion/success-check';

interface FieldState {
  value: string;
  confidence: number | null; // null = manual entry
}

interface ClauseState {
  found: boolean | null;
  quotedText: string;
  section: string;
  procedure: string;
}

const LOW_CONFIDENCE = 0.95;

function Field({
  id,
  label,
  state,
  onChange,
  type = 'text',
  placeholder,
}: {
  id: string;
  label: string;
  state: FieldState;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
}) {
  const low = state.confidence !== null && state.confidence < LOW_CONFIDENCE;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {state.confidence !== null && (
          <Badge variant={low ? 'warning' : 'brand'} className="money">
            {Math.round(state.confidence * 100)}%{low ? ' — check this' : ''}
          </Badge>
        )}
      </div>
      <Input
        id={id}
        type={type}
        step={type === 'number' ? 'any' : undefined}
        value={state.value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn(low && 'border-warning ring-1 ring-warning/40')}
      />
    </div>
  );
}

export function UploadFlow({ orgId }: { orgId: string }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<'upload' | 'extracting' | 'review' | 'saving' | 'done'>('upload');
  const [contractPath, setContractPath] = useState<string | null>(null);
  const [extractionRaw, setExtractionRaw] = useState<Record<string, unknown> | null>(null);
  const [llmUnavailable, setLlmUnavailable] = useState(false);
  const [result, setResult] = useState<{ match?: { confirmed: number; needsReview: number }; recon?: { varianceCents: number } | null }>({});

  const [fields, setFields] = useState<Record<string, FieldState>>({
    funder_name: { value: '', confidence: null },
    funded_amount: { value: '', confidence: null },
    factor_rate: { value: '', confidence: null },
    payback_amount: { value: '', confidence: null },
    specified_percentage: { value: '', confidence: null },
    funded_date: { value: '', confidence: null },
    reconciliation_email: { value: '', confidence: null },
    payment_amount: { value: '', confidence: null },
    payment_frequency: { value: 'weekly', confidence: null },
  });
  const [clause, setClause] = useState<ClauseState>({ found: null, quotedText: '', section: '', procedure: '' });

  function setField(key: string, value: string) {
    setFields((f) => ({ ...f, [key]: { ...f[key], value } }));
  }

  async function handleFile(file: File) {
    setStage('extracting');
    const supabase = createClient();
    const path = `${orgId}/${crypto.randomUUID()}/${file.name.replace(/[^\w.\-]/g, '_')}`;
    const { error: upErr } = await supabase.storage.from('contracts').upload(path, file);
    if (upErr) {
      toast.error(`Upload failed: ${upErr.message}`);
      setStage('upload');
      return;
    }
    setContractPath(path);

    const res = await fetch('/api/mca/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    if (res.status === 501) {
      setLlmUnavailable(true);
      setStage('review');
      toast.info('AI extraction is not configured — enter the terms from your contract below.');
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setLlmUnavailable(true);
      setStage('review');
      toast.error('Extraction failed — enter the terms manually.');
      return;
    }

    const ex = data.extraction as Record<string, { value: unknown; confidence: number } | undefined> & {
      reconciliation_clause?: { found: boolean; quoted_text: string | null; section: string | null; procedure: string | null };
    };
    setExtractionRaw(ex);
    const cents = (v: unknown) => (v == null ? '' : String(Number(v) / 100));
    setFields({
      funder_name: { value: String(ex.funder_name?.value ?? ''), confidence: ex.funder_name?.confidence ?? 0 },
      funded_amount: { value: cents(ex.funded_amount_cents?.value), confidence: ex.funded_amount_cents?.confidence ?? 0 },
      factor_rate: { value: String(ex.factor_rate?.value ?? ''), confidence: ex.factor_rate?.confidence ?? 0 },
      payback_amount: { value: cents(ex.payback_amount_cents?.value), confidence: ex.payback_amount_cents?.confidence ?? 0 },
      specified_percentage: {
        value: ex.specified_percentage?.value != null ? String(Number(ex.specified_percentage.value) * 100) : '',
        confidence: ex.specified_percentage?.confidence ?? 0,
      },
      funded_date: { value: String(ex.funded_date?.value ?? ''), confidence: ex.funded_date?.confidence ?? 0 },
      reconciliation_email: { value: String(ex.reconciliation_email?.value ?? ''), confidence: ex.reconciliation_email?.confidence ?? 0 },
      payment_amount: { value: cents(ex.payment_amount_cents?.value), confidence: ex.payment_amount_cents?.confidence ?? 0 },
      payment_frequency: { value: String(ex.payment_frequency?.value ?? 'weekly'), confidence: ex.payment_frequency?.confidence ?? 0 },
    });
    setClause({
      found: ex.reconciliation_clause?.found ?? false,
      quotedText: ex.reconciliation_clause?.quoted_text ?? '',
      section: ex.reconciliation_clause?.section ?? '',
      procedure: ex.reconciliation_clause?.procedure ?? '',
    });
    setStage('review');
  }

  async function save() {
    setStage('saving');
    const dollars = (s: string) => (s === '' ? null : Math.round(Number(s) * 100));
    const res = await fetch('/api/mca/positions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        funder_name: fields.funder_name.value,
        funded_amount_cents: dollars(fields.funded_amount.value),
        factor_rate: Number(fields.factor_rate.value || 0),
        payback_amount_cents: dollars(fields.payback_amount.value),
        specified_percentage: Number(fields.specified_percentage.value || 0) / 100,
        funded_date: fields.funded_date.value,
        reconciliation_email: fields.reconciliation_email.value || null,
        payment_amount_cents: dollars(fields.payment_amount.value),
        payment_frequency: fields.payment_frequency.value || null,
        contract_file_path: contractPath,
        extraction: extractionRaw,
        reconciliation_clause_found: clause.found,
        reconciliation_clause_text: clause.quotedText || null,
        reconciliation_clause_section: clause.section || null,
        reconciliation_procedure: clause.procedure || null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(
        data.error === 'limit_reached'
          ? 'Position limit reached for your plan.'
          : data.error === 'feature_locked'
            ? 'MCA reconciliation unlocks on Pro.'
            : `Could not save: ${data.error ?? 'unknown error'}`,
      );
      setStage('review');
      return;
    }
    setResult({ match: data.match, recon: data.firstReconciliation });
    setStage('done');
  }

  if (stage === 'upload' || stage === 'extracting') {
    return (
      <div>
        <button
          onClick={() => fileInput.current?.click()}
          disabled={stage === 'extracting'}
          className="flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-stroke bg-white px-6 py-20 text-center transition-colors hover:border-brand"
        >
          {stage === 'extracting' ? (
            <>
              <Loader2 className="h-8 w-8 animate-spin text-brand" />
              <p className="mt-4 text-sm font-medium">Reading your contract…</p>
              <p className="mt-1 text-xs text-ink-muted">
                Extracting terms, payment schedule, and the reconciliation clause.
              </p>
            </>
          ) : (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft/50">
                <FileUp className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-medium">Upload your MCA agreement</p>
              <p className="mt-1 text-xs text-ink-muted">PDF or photo · stays private to your organization</p>
            </>
          )}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
          }}
        />
        <p className="mt-4 text-center text-xs text-ink-muted">
          No contract handy?{' '}
          <button onClick={() => setStage('review')} className="underline underline-offset-4 hover:text-ink">
            Enter the terms manually
          </button>
        </p>
      </div>
    );
  }

  if (stage === 'done') {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center py-12 text-center">
        <SuccessCheck />
        <h2 className="mt-5 font-display text-2xl tracking-tight">Position saved.</h2>
        <p className="mt-2 max-w-md text-sm text-ink-muted">
          {result.match
            ? `${result.match.confirmed} funder debits matched automatically${result.match.needsReview ? ` (${result.match.needsReview} need a quick look)` : ''}.`
            : ''}
          {result.recon && result.recon.varianceCents > 0
            ? ` First reconciliation: you overpaid ${formatCents(result.recon.varianceCents)} last month.`
            : ''}
        </p>
        <Button variant="brand" size="lg" className="mt-6" onClick={() => { router.push('/advances'); router.refresh(); }}>
          View your advances
        </Button>
      </motion.div>
    );
  }

  return (
    <div className="space-y-6">
      {llmUnavailable && (
        <p className="rounded-xl bg-offwhite p-3 text-xs text-ink-muted">
          Manual entry — copy these values from your agreement. AI extraction activates when an
          Anthropic API key is configured.
        </p>
      )}
      {!llmUnavailable && extractionRaw && (
        <p className="rounded-xl bg-brand-soft/30 p-3 text-xs">
          Extracted from your contract. <span className="font-medium">Confirm every field</span> —
          anything below 95% confidence is flagged.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="f-funder" label="Funder name" state={fields.funder_name} onChange={(v) => setField('funder_name', v)} placeholder="Rapid Advance Funding" />
        <Field id="f-date" label="Funded date" type="date" state={fields.funded_date} onChange={(v) => setField('funded_date', v)} />
        <Field id="f-amount" label="Funded amount / purchase price ($)" type="number" state={fields.funded_amount} onChange={(v) => setField('funded_amount', v)} placeholder="150000" />
        <Field id="f-factor" label="Factor rate" type="number" state={fields.factor_rate} onChange={(v) => setField('factor_rate', v)} placeholder="1.38" />
        <Field id="f-payback" label="Payback amount ($)" type="number" state={fields.payback_amount} onChange={(v) => setField('payback_amount', v)} placeholder="207000" />
        <Field id="f-pct" label="Specified percentage (%)" type="number" state={fields.specified_percentage} onChange={(v) => setField('specified_percentage', v)} placeholder="12" />
        <Field id="f-payment" label="Payment amount ($)" type="number" state={fields.payment_amount} onChange={(v) => setField('payment_amount', v)} placeholder="2875" />
        <div className="space-y-1.5">
          <Label htmlFor="f-freq">Payment frequency</Label>
          <select
            id="f-freq"
            value={fields.payment_frequency.value}
            onChange={(e) => setField('payment_frequency', e.target.value)}
            className="h-10 w-full rounded-xl border border-stroke bg-white px-3 text-sm"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </div>
        <Field id="f-email" label="Reconciliation / support email" type="email" state={fields.reconciliation_email} onChange={(v) => setField('reconciliation_email', v)} placeholder="reconciliations@funder.com" />
      </div>

      <div className="rounded-2xl border border-stroke bg-white p-5">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Reconciliation clause</p>
          <select
            value={clause.found === null ? '' : clause.found ? 'yes' : 'no'}
            onChange={(e) => setClause((c) => ({ ...c, found: e.target.value === 'yes' }))}
            className="h-9 rounded-xl border border-stroke bg-white px-2 text-sm"
            aria-label="Clause present"
          >
            <option value="">Present in the contract?</option>
            <option value="yes">Yes — clause found</option>
            <option value="no">No clause found</option>
          </select>
        </div>
        {clause.found ? (
          <div className="mt-3 space-y-3">
            <Input
              value={clause.section}
              onChange={(e) => setClause((c) => ({ ...c, section: e.target.value }))}
              placeholder="Section (e.g. Section 4(c))"
              aria-label="Clause section"
            />
            <textarea
              value={clause.quotedText}
              onChange={(e) => setClause((c) => ({ ...c, quotedText: e.target.value }))}
              rows={3}
              placeholder="Exact quoted text of the reconciliation / true-up provision"
              aria-label="Clause text"
              className="w-full rounded-xl border border-stroke bg-white p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            />
          </div>
        ) : clause.found === false ? (
          <p className="mt-3 rounded-xl bg-warning/10 p-3 text-sm text-warning">
            No reconciliation right detected — Alic will still track overpayment for you, but
            won&apos;t draft refund requests without a contractual basis. Review the contract.
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-3">
        <Button variant="ghost" onClick={() => setStage('upload')}>
          Back
        </Button>
        <Button
          variant="brand"
          size="lg"
          onClick={save}
          disabled={
            stage === 'saving' ||
            !fields.funder_name.value ||
            !fields.funded_amount.value ||
            !fields.funded_date.value ||
            !fields.specified_percentage.value
          }
        >
          {stage === 'saving' ? 'Saving & reconciling…' : 'Save position'}
        </Button>
      </div>
    </div>
  );
}
