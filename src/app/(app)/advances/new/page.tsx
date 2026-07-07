import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getOrgContext } from '@/lib/data/context';
import { canAddMcaPosition } from '@/lib/entitlements';
import { createClient } from '@/lib/supabase/server';
import { PageHeader } from '@/components/page-header';
import { EmptyState } from '@/components/empty-state';
import { Banknote } from 'lucide-react';
import { UploadFlow } from './upload-flow';

export const metadata = { title: 'Add advance' };

export default async function NewAdvancePage() {
  const { org, entitlements } = await getOrgContext();
  const supabase = await createClient();
  const { count } = await supabase
    .from('mca_positions')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', org.id)
    .neq('status', 'archived');

  const gate = canAddMcaPosition(entitlements, count ?? 0);
  if (!gate.allowed) {
    return (
      <EmptyState
        icon={Banknote}
        title={gate.reason === 'limit_reached' ? 'Position limit reached' : 'MCA reconciliation is a Pro feature'}
        body={
          gate.reason === 'limit_reached'
            ? 'Your plan covers up to 2 positions — Premium reconciles unlimited advances.'
            : 'Upload contracts, auto-detect funder debits, and recover monthly overpayments.'
        }
        ctaLabel="See plans"
        ctaHref="/upgrade"
      />
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/advances" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Advances
      </Link>
      <PageHeader
        title="Add an advance"
        description="Upload the agreement and Alic extracts everything — you confirm each field before anything is saved."
      />
      <UploadFlow orgId={org.id} />
    </div>
  );
}
