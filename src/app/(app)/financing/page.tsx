import { HandCoins } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { daysFromToday } from '@/lib/format';
import {
  FINANCING_ROW_ORDER,
  type FinancingOfferType,
} from '@/lib/financing-providers';
import { EmptyState } from '@/components/empty-state';
import { FinancingPanel } from './financing-panel';

export const metadata = { title: 'Financing' };

export default async function FinancingPage() {
  const { org } = await getOrgContext();
  const supabase = await createClient();

  const [{ data: offers }, { data: alert }] = await Promise.all([
    supabase
      .from('financing_offers')
      .select('*')
      .eq('organization_id', org.id)
      .is('dismissed_at', null)
      .order('est_time_to_fund_days', { ascending: true }),
    supabase
      .from('alerts')
      .select('projected_date')
      .eq('organization_id', org.id)
      .is('resolved_at', null)
      .order('fired_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!offers?.length) {
    return (
      <EmptyState
        icon={HandCoins}
        title="No financing needed right now"
        body="When your forecast shows a shortfall coming, Alic lays out your options here — ranked from cheapest to most expensive — while you still have time to arrange them."
        ctaLabel="View forecast"
        ctaHref="/forecast"
      />
    );
  }

  const offerByType = new Map(
    offers.map((o) => [o.offer_type as FinancingOfferType, o]),
  );

  const rowOffers = FINANCING_ROW_ORDER.filter((t) => offerByType.has(t)).map((t) => {
    const o = offerByType.get(t)!;
    return {
      id: o.id,
      offer_type: t,
      detail: o.detail,
      amount_min_cents: o.amount_min_cents,
      amount_max_cents: o.amount_max_cents,
      est_time_to_fund_days: o.est_time_to_fund_days,
      cost_note: o.cost_note,
      cta_url: o.cta_url,
    };
  });

  const daysUntilShortfall = alert?.projected_date ? daysFromToday(alert.projected_date) : null;

  return (
    <FinancingPanel daysUntilShortfall={daysUntilShortfall} offers={rowOffers} />
  );
}
