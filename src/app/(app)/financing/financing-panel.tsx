'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, Mail } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ProviderLogo } from '@/components/financing/provider-logo';
import {
  formatCostNote,
  formatFundsIn,
  formatOfferAmount,
} from '@/lib/financing-format';
import {
  featuredProviderForCategory,
  hasReferralLinks,
  isFinancingCategory,
  type FinancingProvider,
  type FinancingOfferType,
} from '@/lib/financing-providers';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';

const CARD_WIDTH = 236;
const CARD_GAP = 12;
const SCROLL_STEP = CARD_WIDTH + CARD_GAP;

const CATEGORY_LABELS: Record<FinancingOfferType, string> = {
  collect_receivables: 'Collect overdue A/R',
  invoice_factoring: 'Invoice factoring',
  line_of_credit: 'Line of credit',
  term_loan: 'Term loan',
  sba_loan: 'SBA loan',
};

const TILE_BADGES: Partial<
  Record<FinancingOfferType, { label: string; className: string }>
> = {
  collect_receivables: {
    label: 'Free',
    className: 'bg-brand-soft text-ink',
  },
  invoice_factoring: {
    label: 'Healthiest borrowing',
    className: 'bg-brand-soft text-ink',
  },
  sba_loan: {
    label: 'Slowest · cheapest',
    className: 'border border-stroke bg-white text-ink-muted',
  },
};

export interface FinancingOfferRow {
  id: string;
  offer_type: FinancingOfferType;
  detail: string | null;
  amount_min_cents: number | null;
  amount_max_cents: number | null;
  est_time_to_fund_days: number | null;
  cost_note: string | null;
  cta_url: string | null;
}

export function FinancingPanel({
  daysUntilShortfall,
  offers,
}: {
  daysUntilShortfall: number | null;
  offers: FinancingOfferRow[];
}) {
  const router = useRouter();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(false);

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    checkScroll();
    el.addEventListener('scroll', checkScroll, { passive: true });
    window.addEventListener('resize', checkScroll);
    return () => {
      el.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
    };
  }, [checkScroll, offers.length]);

  async function trackClick(offerId: string, provider?: FinancingProvider) {
    const supabase = createClient();
    await supabase
      .from('financing_offers')
      .update({
        clicked_at: new Date().toISOString(),
        ...(provider && {
          metadata: {
            provider_id: provider.id,
            provider_name: provider.name,
            category: provider.category,
            action: 'apply',
          },
        }),
      })
      .eq('id', offerId);
    router.refresh();
  }

  const subtitle =
    daysUntilShortfall !== null
      ? `You have ${daysUntilShortfall} days before your projected shortfall — options below, healthiest first.`
      : 'Options below, ordered healthiest first.';

  return (
    <div className="rounded-xl bg-offwhite p-4">
      <div className="rounded-xl border border-stroke bg-white px-[22px] py-6">
        <h1 className="font-display text-2xl font-medium">Financing</h1>
        <p className="mt-1.5 text-sm text-ink-muted">{subtitle}</p>

        <div className="relative mt-[18px]">
          <div
            ref={scrollRef}
            className={cn(
              'flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1.5',
              '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            )}
          >
            {offers.map((offer) => {
              const isCollect = offer.offer_type === 'collect_receivables';
              const badge = TILE_BADGES[offer.offer_type];
              const provider = isFinancingCategory(offer.offer_type)
                ? featuredProviderForCategory(offer.offer_type)
                : null;
              const applyUrl = provider ? (provider.referralUrl ?? provider.url) : null;

              return (
                <article
                  key={offer.id}
                  className={cn(
                    'flex min-h-[360px] w-[236px] shrink-0 snap-start flex-col overflow-hidden rounded-[10px] border bg-white',
                    isCollect ? 'border-[1.5px] border-brand' : 'border-stroke',
                  )}
                >
                  <div
                    className={cn(
                      'relative shrink-0 overflow-hidden rounded-t-[9px]',
                      isCollect && 'flex h-[120px] items-center justify-center bg-brand-soft/40',
                    )}
                  >
                    {isCollect ? (
                      <Mail className="h-9 w-9 text-brand" aria-hidden />
                    ) : (
                      provider && (
                        <ProviderLogo
                          name={provider.name}
                          domain={provider.domain}
                          brandColor={provider.brandColor}
                        />
                      )
                    )}
                    {badge && (
                      <span
                        className={cn(
                          'absolute left-2 top-2 z-10 rounded-full px-2 py-0.5 text-[10.5px] font-medium leading-none',
                          badge.className,
                        )}
                      >
                        {badge.label}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col px-3.5 pb-4 pt-3.5">
                    {provider ? (
                      <>
                        <h2 className="text-sm font-semibold leading-snug">{provider.name}</h2>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {CATEGORY_LABELS[offer.offer_type]}
                        </p>
                      </>
                    ) : (
                      <h2 className="text-sm font-semibold leading-snug">
                        {CATEGORY_LABELS[offer.offer_type]}
                      </h2>
                    )}
                    {offer.detail && (
                      <p className="mt-1.5 text-xs leading-snug text-ink-muted">{offer.detail}</p>
                    )}

                    <dl className="mt-3 space-y-1">
                      <div className="text-[12.5px] text-ink-muted">
                        <span className="font-semibold text-ink">Amount: </span>
                        {formatOfferAmount(offer.amount_min_cents, offer.amount_max_cents)}
                      </div>
                      <div className="text-[12.5px] text-ink-muted">
                        <span className="font-semibold text-ink">Funds in: </span>
                        {formatFundsIn(offer.est_time_to_fund_days)}
                      </div>
                      <div className="text-[12.5px] text-ink-muted">
                        <span className="font-semibold text-ink">Cost: </span>
                        {formatCostNote(offer.cost_note)}
                      </div>
                    </dl>

                    <div className="mt-auto pt-4">
                      {isCollect && offer.cta_url ? (
                        <Link
                          href={offer.cta_url}
                          onClick={() => void trackClick(offer.id)}
                          className={cn(
                            buttonVariants({ variant: 'brand', size: 'sm' }),
                            'h-[34px] w-full text-[13px] font-medium',
                          )}
                        >
                          Start chasing
                        </Link>
                      ) : (
                        applyUrl && (
                          <a
                            href={applyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void trackClick(offer.id, provider!)}
                            className={cn(
                              buttonVariants({ variant: 'brand', size: 'sm' }),
                              'h-[34px] w-full text-[13px] font-medium',
                            )}
                          >
                            Apply now
                          </a>
                        )
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {!atEnd && offers.length > 1 && (
            <button
              type="button"
              aria-label="Scroll to more options"
              onClick={() => scrollRef.current?.scrollBy({ left: SCROLL_STEP, behavior: 'smooth' })}
              className="absolute -right-1.5 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-stroke bg-white hover:bg-offwhite sm:flex"
            >
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>

        <p className="mt-4 text-[11.5px] leading-relaxed text-ink-muted">
          Ordered healthiest first. Educational, not financial advice; terms shown are typical ranges,
          not offers.
          {hasReferralLinks() &&
            ' Some links may be referral links — Alic may receive compensation if you apply through them.'}
        </p>
      </div>
    </div>
  );
}
