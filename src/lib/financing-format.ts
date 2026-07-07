import { formatCents } from '@/lib/utils';

/** Compact headline amounts: $10k – $50k */
export function compactMoney(cents: number): string {
  const dollars = cents / 100;
  if (Math.abs(dollars) >= 1_000) {
    const k = dollars / 1_000;
    return `$${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return formatCents(cents, { showCents: false });
}

export function formatOfferAmount(
  minCents: number | null,
  maxCents: number | null,
): string {
  if (minCents == null && maxCents == null) return '—';
  if (minCents != null && maxCents != null && minCents !== maxCents) {
    return `${compactMoney(minCents)} – ${compactMoney(maxCents)}`;
  }
  const single = minCents ?? maxCents!;
  return formatCents(single, { showCents: false });
}

export function formatFundsIn(days: number | null): string {
  if (days == null) return '—';
  return `~${days} days`;
}

export function formatCostNote(note: string | null): string {
  if (!note) return '—';
  return note
    .replace(/^Typically\s+/i, '')
    .replace(/^Effective cost\s+/i, '')
    .replace(/^Free — it's already your money\./i, '$0')
    .replace(/^Free — it’s already your money\./i, '$0')
    .replace(/\.\s*$/, '');
}
