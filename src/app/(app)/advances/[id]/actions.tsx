'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Mail, X } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CopyButton } from '@/components/copy-button';
import { SuccessCheck } from '@/components/motion/success-check';

/** Confirm / reject an auto-matched funder debit. */
export function PaymentConfirm({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function set(confirmed: boolean) {
    setBusy(true);
    const supabase = createClient();
    if (confirmed) {
      await supabase.from('mca_payments').update({ confirmed: true, matched_by: 'manual' }).eq('id', paymentId);
    } else {
      await supabase.from('mca_payments').delete().eq('id', paymentId);
    }
    setBusy(false);
    router.refresh();
  }

  return (
    <span className="inline-flex items-center gap-1">
      <button
        onClick={() => set(true)}
        disabled={busy}
        className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-brand-soft/60 hover:text-ink"
        aria-label="Confirm this is a funder debit"
      >
        <Check className="h-4 w-4" />
      </button>
      <button
        onClick={() => set(false)}
        disabled={busy}
        className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger"
        aria-label="Not a funder debit"
      >
        <X className="h-4 w-4" />
      </button>
    </span>
  );
}

/** Tag an untagged bank debit as a payment on this position. */
export function TagDebit({
  positionId,
  orgId,
  candidates,
}: {
  positionId: string;
  orgId: string;
  candidates: { id: string; label: string; amountCents: number; date: string }[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);

  async function tag() {
    const c = candidates.find((x) => x.id === selected);
    if (!c) return;
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.from('mca_payments').insert({
      organization_id: orgId,
      position_id: positionId,
      bank_transaction_id: c.id,
      amount_cents: c.amountCents,
      payment_date: c.date,
      matched_by: 'manual',
      confirmed: true,
    });
    setBusy(false);
    if (error) {
      toast.error('Could not tag that transaction.');
      return;
    }
    setSelected('');
    toast.success('Tagged as a funder debit.');
    router.refresh();
  }

  if (!candidates.length) return null;
  return (
    <div className="mt-3 flex items-center gap-2">
      <select
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
        className="h-9 flex-1 rounded-xl border border-stroke bg-white px-2 text-sm"
        aria-label="Tag a bank debit"
      >
        <option value="">Tag another bank debit as a payment…</option>
        {candidates.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
      <Button variant="secondary" size="sm" onClick={tag} disabled={!selected || busy}>
        Tag
      </Button>
    </div>
  );
}

/** Run a reconciliation for a custom period. */
export function CustomPeriodRun({ positionId }: { positionId: string }) {
  const router = useRouter();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    const res = await fetch('/api/mca/reconcile', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ positionId, periodStart: start, periodEnd: end }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      toast.error(
        data.error === 'already_exists'
          ? 'A reconciliation for that period already exists.'
          : data.error === 'no_revenue_data'
            ? 'No revenue data for that period yet.'
            : 'Could not run the reconciliation.',
      );
      return;
    }
    toast.success('Reconciliation computed.');
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="w-40" aria-label="Period start" />
      <span className="text-xs text-ink-muted">to</span>
      <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="w-40" aria-label="Period end" />
      <Button variant="secondary" size="sm" onClick={run} disabled={!start || !end || busy}>
        {busy ? 'Computing…' : 'Reconcile period'}
      </Button>
    </div>
  );
}

/** Preview → approve → send the refund request email. */
export function ReconEmailButton({
  reconciliationId,
  clauseFound,
  disabled,
}: {
  reconciliationId: string;
  clauseFound: boolean;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  async function openPreview() {
    if (!clauseFound) {
      toast.error('No reconciliation right detected in the contract — review before requesting refunds.');
      return;
    }
    setOpen(true);
    setLoading(true);
    const res = await fetch('/api/mca/recon-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reconciliationId }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setOpen(false);
      toast.error(
        data.error === 'no_reconciliation_email'
          ? 'No reconciliation email on the position — add one first.'
          : data.hint ?? 'Could not build the preview.',
      );
      return;
    }
    setTo(data.preview.to);
    setSubject(data.preview.subject);
    setBody(data.preview.body);
  }

  async function send() {
    setSending(true);
    const res = await fetch('/api/mca/recon-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reconciliationId, send: true, subject, body }),
    });
    setSending(false);
    if (!res.ok) {
      toast.error('Send failed — nothing was recorded.');
      return;
    }
    setSent(true);
    setTimeout(() => {
      setOpen(false);
      setSent(false);
      router.refresh();
    }, 1600);
  }

  return (
    <>
      <Button variant="brand" size="sm" onClick={openPreview} disabled={disabled}>
        <Mail className="h-3.5 w-3.5" /> Review & send
      </Button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4"
            onClick={() => !sending && setOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 400, damping: 32 }}
              className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stroke bg-white p-6"
              onClick={(e) => e.stopPropagation()}
            >
              {sent ? (
                <div className="flex flex-col items-center py-10 text-center">
                  <SuccessCheck />
                  <p className="mt-4 text-sm font-medium">Refund request sent.</p>
                  <p className="mt-1 text-xs text-ink-muted">The funder&apos;s reply lands in your inbox. Follow-up reminders are on.</p>
                </div>
              ) : loading ? (
                <p className="py-12 text-center text-sm text-ink-muted">Building the request from your reconciliation…</p>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold">Refund request</h3>
                    <CopyButton text={`To: ${to}\nSubject: ${subject}\n\n${body}`} label="Copy email" />
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    To: <span className="font-medium text-ink">{to}</span> · replies go to your inbox
                  </p>
                  <Input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-4" aria-label="Subject" />
                  <textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    rows={16}
                    aria-label="Email body"
                    className="mt-3 w-full rounded-xl border border-stroke bg-white p-3 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  />
                  <div className="mt-4 flex items-center justify-end gap-2">
                    <Button variant="ghost" onClick={() => setOpen(false)}>
                      Cancel
                    </Button>
                    <Button variant="brand" onClick={send} disabled={sending}>
                      {sending ? 'Sending…' : 'Approve & send'}
                    </Button>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/** Mark funder response / refund received on a sent reconciliation. */
export function ReconStatusActions({ reconciliationId, status }: { reconciliationId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function update(next: string, refundedField = false) {
    setBusy(true);
    const supabase = createClient();
    const patch: Record<string, unknown> = { status: next };
    if (refundedField) {
      const { data: recon } = await supabase.from('reconciliations').select('variance_cents').eq('id', reconciliationId).single();
      patch.refunded_amount_cents = recon?.variance_cents ?? null;
    }
    await supabase.from('reconciliations').update(patch).eq('id', reconciliationId);
    setBusy(false);
    toast.success('Updated.');
    router.refresh();
  }

  if (status === 'sent' || status === 'funder_responded') {
    return (
      <span className="inline-flex items-center gap-2 text-xs">
        {status === 'sent' && (
          <button onClick={() => update('funder_responded')} disabled={busy} className="text-ink-muted underline-offset-2 hover:underline">
            Funder responded
          </button>
        )}
        <button onClick={() => update('refunded', true)} disabled={busy} className="text-ink-muted underline-offset-2 hover:underline">
          Refund received
        </button>
        <button onClick={() => update('disputed')} disabled={busy} className="text-ink-muted underline-offset-2 hover:underline">
          Disputed
        </button>
      </span>
    );
  }
  return null;
}
