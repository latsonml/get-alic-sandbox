/** Financing marketplace provider catalog — verified product pages, July 2026. */

export type FinancingCategory =
  | 'invoice_factoring'
  | 'line_of_credit'
  | 'term_loan'
  | 'sba_loan';

/** All financing row types including Alic's own collect-A/R option. */
export type FinancingOfferType = 'collect_receivables' | FinancingCategory;

/** Single horizontal row order — healthiest first (matches product mockup). */
export const FINANCING_ROW_ORDER: FinancingOfferType[] = [
  'collect_receivables',
  'invoice_factoring',
  'line_of_credit',
  'term_loan',
  'sba_loan',
];

export interface FinancingProvider {
  id: string;
  category: FinancingCategory;
  name: string;
  domain: string;
  brandColor: string;
  url: string;
  amountRange: string;
  fundsInDays: string;
  typicalCost: string;
  /** Minimum monthly revenue in cents (0 = no minimum published). */
  minRevenueCents: number;
  /** Minimum months in business (0 = no minimum published). */
  minMonthsInBusiness: number;
  verifiedOn: string;
  /** Optional marketplace / partner note (e.g. Lendio). */
  marketplaceNote?: string;
  /** Referral or affiliate link — triggers disclosure when any provider has one. */
  referralUrl?: string;
}

export const FINANCING_PROVIDERS: FinancingProvider[] = [
  {
    id: 'altline',
    category: 'invoice_factoring',
    name: 'altLINE',
    domain: 'altline.com',
    brandColor: '#16324F',
    url: 'https://altline.com',
    amountRange: '$10,000–$4,000,000',
    fundsInDays: '~4 days',
    typicalCost: '0.5–3.5% per 30 days',
    minRevenueCents: 1_500_000,
    minMonthsInBusiness: 0,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'fundthru',
    category: 'invoice_factoring',
    name: 'FundThrough',
    domain: 'fundthrough.com',
    brandColor: '#E8590C',
    url: 'https://www.fundthrough.com',
    amountRange: '$5,000–$3,000,000',
    fundsInDays: '~1 day',
    typicalCost: '1–4% per 30 days',
    minRevenueCents: 500_000,
    minMonthsInBusiness: 6,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'triumph',
    category: 'invoice_factoring',
    name: 'Triumph Business Capital',
    domain: 'triumphbcap.com',
    brandColor: '#14532D',
    url: 'https://www.triumphbcap.com',
    amountRange: '$10,000–$5,000,000',
    fundsInDays: '~2 days',
    typicalCost: '1–4% per 30 days',
    minRevenueCents: 1_000_000,
    minMonthsInBusiness: 0,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'bluevine',
    category: 'line_of_credit',
    name: 'Bluevine',
    domain: 'bluevine.com',
    brandColor: '#1B4ED8',
    url: 'https://www.bluevine.com/business-loans/line-of-credit',
    amountRange: '$5,000–$250,000',
    fundsInDays: '~1 day',
    typicalCost: '7.8–25% APR',
    minRevenueCents: 1_000_000,
    minMonthsInBusiness: 12,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'fundbox',
    category: 'line_of_credit',
    name: 'Fundbox',
    domain: 'fundbox.com',
    brandColor: '#0B7285',
    url: 'https://fundbox.com',
    amountRange: '$1,000–$150,000',
    fundsInDays: '~1 day',
    typicalCost: '4.66%+ total fees',
    minRevenueCents: 500_000,
    minMonthsInBusiness: 6,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'ondeck-loc',
    category: 'line_of_credit',
    name: 'OnDeck',
    domain: 'ondeck.com',
    brandColor: '#111827',
    url: 'https://www.ondeck.com/business-line-of-credit',
    amountRange: '$5,000–$250,000',
    fundsInDays: '~1 day',
    typicalCost: '11.89–63.5% APR',
    minRevenueCents: 833_333,
    minMonthsInBusiness: 12,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'biz2credit',
    category: 'term_loan',
    name: 'Biz2Credit',
    domain: 'biz2credit.com',
    brandColor: '#5B21B6',
    url: 'https://www.biz2credit.com',
    amountRange: '$25,000–$6,000,000',
    fundsInDays: '~3 days',
    typicalCost: '7.99–30% APR',
    minRevenueCents: 1_000_000,
    minMonthsInBusiness: 6,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'funding-circle',
    category: 'term_loan',
    name: 'Funding Circle',
    domain: 'fundingcircle.com',
    brandColor: '#0E7490',
    url: 'https://www.fundingcircle.com/us/business-loans',
    amountRange: '$25,000–$500,000',
    fundsInDays: '~3 days',
    typicalCost: '7.49–36% APR',
    minRevenueCents: 500_000,
    minMonthsInBusiness: 24,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'ondeck-term',
    category: 'term_loan',
    name: 'OnDeck',
    domain: 'ondeck.com',
    brandColor: '#111827',
    url: 'https://www.ondeck.com/small-business-loans',
    amountRange: '$5,000–$250,000',
    fundsInDays: '~1 day',
    typicalCost: '11.89–63.5% APR',
    minRevenueCents: 833_333,
    minMonthsInBusiness: 12,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'live-oak',
    category: 'sba_loan',
    name: 'Live Oak Bank',
    domain: 'liveoakbank.com',
    brandColor: '#166534',
    url: 'https://www.liveoakbank.com/business-loans/sba-loans',
    amountRange: '$10,000–$500,000',
    fundsInDays: '~45 days',
    typicalCost: 'Prime + 2.25–4.75%',
    minRevenueCents: 0,
    minMonthsInBusiness: 24,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'smartbiz',
    category: 'sba_loan',
    name: 'SmartBiz',
    domain: 'smartbizloans.com',
    brandColor: '#1E3A8A',
    url: 'https://www.smartbizloans.com',
    amountRange: '$30,000–$500,000',
    fundsInDays: '~30 days',
    typicalCost: 'Prime + 2.75–4.75%',
    minRevenueCents: 500_000,
    minMonthsInBusiness: 24,
    verifiedOn: '2026-07-06',
  },
  {
    id: 'lendio',
    category: 'sba_loan',
    name: 'Lendio',
    domain: 'lendio.com',
    brandColor: '#9A3412',
    url: 'https://www.lendio.com/small-business-loans/sba-loans',
    amountRange: '$5,000–$5,000,000',
    fundsInDays: '~14 days',
    typicalCost: 'Varies by lender',
    minRevenueCents: 0,
    minMonthsInBusiness: 6,
    verifiedOn: '2026-07-06',
    marketplaceNote: 'Marketplace — matches you to lenders',
  },
];

export function providersForCategory(category: FinancingCategory): FinancingProvider[] {
  return FINANCING_PROVIDERS.filter((p) => p.category === category);
}

/** Primary marketplace partner shown on the financing row for each category. */
export function featuredProviderForCategory(category: FinancingCategory): FinancingProvider {
  return providersForCategory(category)[0];
}

export function providerById(id: string): FinancingProvider | undefined {
  return FINANCING_PROVIDERS.find((p) => p.id === id);
}

export function hasReferralLinks(): boolean {
  return FINANCING_PROVIDERS.some((p) => Boolean(p.referralUrl));
}

export function isFinancingCategory(type: FinancingOfferType): type is FinancingCategory {
  return type !== 'collect_receivables';
}
