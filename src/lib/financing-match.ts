import type { FinancingProvider } from '@/lib/financing-providers';

export type MatchLevel = 'likely' | 'possible';
export type MatchConstraint = 'revenue' | 'time_in_business';

export interface OrgMatchProfile {
  monthlyRevenueCents: number | null;
  monthsInBusiness: number | null;
  mcaCount: number | null;
  teamSize: string | null;
}

export interface MatchResult {
  level: MatchLevel;
  constraint?: MatchConstraint;
}

const REVENUE_BAND_CENTS: Record<string, number> = {
  under_10k: 500_000,
  '10k_50k': 2_500_000,
  '50k_250k': 12_500_000,
  '250k_plus': 30_000_000,
};

export function parseRevenueBand(band: string | null | undefined): number | null {
  if (!band) return null;
  return REVENUE_BAND_CENTS[band] ?? null;
}

export function monthsSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const start = new Date(iso);
  const now = new Date();
  const months =
    (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  return Math.max(0, months);
}

export function computeMatch(
  provider: FinancingProvider,
  profile: OrgMatchProfile,
): MatchResult | null {
  const { monthlyRevenueCents, monthsInBusiness } = profile;
  if (monthlyRevenueCents == null && monthsInBusiness == null) return null;

  const needsRevenue = provider.minRevenueCents > 0;
  const needsMonths = provider.minMonthsInBusiness > 0;

  const revenuePass =
    !needsRevenue ||
    (monthlyRevenueCents != null && monthlyRevenueCents >= provider.minRevenueCents);
  const revenueClose =
    needsRevenue &&
    monthlyRevenueCents != null &&
    monthlyRevenueCents >= provider.minRevenueCents * 0.75;

  const monthsPass =
    !needsMonths ||
    (monthsInBusiness != null && monthsInBusiness >= provider.minMonthsInBusiness);
  const monthsClose =
    needsMonths &&
    monthsInBusiness != null &&
    monthsInBusiness >= provider.minMonthsInBusiness * 0.75;

  const hasRevenue = monthlyRevenueCents != null;
  const hasMonths = monthsInBusiness != null;

  if (hasRevenue && hasMonths) {
    if (revenuePass && monthsPass) return { level: 'likely' };
    if (revenuePass && !monthsPass) {
      return { level: 'possible', constraint: 'time_in_business' };
    }
    if (!revenuePass && monthsPass) {
      return { level: 'possible', constraint: 'revenue' };
    }
    if (revenueClose || monthsClose) {
      if (!revenuePass && !monthsPass) {
        return { level: 'possible', constraint: 'revenue' };
      }
      if (!revenuePass) return { level: 'possible', constraint: 'revenue' };
      return { level: 'possible', constraint: 'time_in_business' };
    }
    return null;
  }

  if (hasRevenue && needsRevenue) {
    if (revenuePass) return { level: 'likely' };
    if (revenueClose) return { level: 'possible', constraint: 'revenue' };
    return null;
  }

  if (hasMonths && needsMonths) {
    if (monthsPass) return { level: 'likely' };
    if (monthsClose) return { level: 'possible', constraint: 'time_in_business' };
    return null;
  }

  if (revenuePass && monthsPass) return { level: 'possible' };
  return null;
}

export function matchLineText(result: MatchResult): string {
  if (result.level === 'likely') {
    return 'Likely fit — based on your revenue';
  }
  if (result.constraint === 'revenue') {
    return 'Possible fit — revenue below minimum';
  }
  if (result.constraint === 'time_in_business') {
    return 'Possible fit — time in business below minimum';
  }
  return 'Possible fit — below published minimums';
}

export function matchTooltipText(profile: OrgMatchProfile): string {
  const parts: string[] = [];
  if (profile.monthlyRevenueCents != null) {
    parts.push('monthly revenue band from your profile');
  }
  if (profile.monthsInBusiness != null) {
    parts.push('time in business');
  }
  if (profile.mcaCount != null && profile.mcaCount > 0) {
    parts.push('active cash advances on file');
  }
  const basis = parts.length ? parts.join(', ') : 'your business profile';
  return `Fit is estimated from ${basis} against each provider's published minimums. This is not a guarantee of approval.`;
}
