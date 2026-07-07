import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { ensureDefaultSequence } from '@/lib/server/chase';
import { FadeIn } from '@/components/motion/fade-in';
import { PageHeader } from '@/components/page-header';
import { StepEditor, type StepRow } from './step-editor';

export const metadata = { title: 'Chase sequences' };

export default async function SequencesPage() {
  const { org } = await getOrgContext();
  await ensureDefaultSequence(org.id);

  const supabase = await createClient();
  const { data: sequences } = await supabase
    .from('chase_sequences')
    .select('id, name, description, is_default, chase_steps (id, position, delay_days, tone, subject_template, body_template)')
    .eq('organization_id', org.id)
    .eq('direction', 'ar')
    .order('created_at');

  return (
    <div>
      <Link
        href="/invoices"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Invoices
      </Link>
      <PageHeader
        title="Chase sequences"
        description="Every step ships with real copy and a working preview — edit anything, copy any email to send manually, or let AI adjust the tone. Timing is relative to each invoice's due date."
      />

      <div className="space-y-8">
        {(sequences ?? []).map((seq) => (
          <div key={seq.id}>
            <div className="mb-3">
              <h2 className="text-base font-semibold">{seq.name}</h2>
              {seq.description && <p className="text-sm text-ink-muted">{seq.description}</p>}
            </div>
            <div className="space-y-4">
              {(seq.chase_steps as StepRow[])
                .slice()
                .sort((a, b) => a.position - b.position)
                .map((step, i) => (
                  <FadeIn key={step.id} index={i}>
                    <StepEditor step={step} />
                  </FadeIn>
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
