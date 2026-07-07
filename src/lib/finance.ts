/**
 * Financial display math. Educational figures only (the compliance posture:
 * information, not financial advice).
 */

/**
 * Effective APR equivalent of a fixed-payment advance: the annualized IRR of
 * receiving `fundedCents` and paying `paymentCents` every period for
 * `totalPayments` periods. Solved by bisection on the per-period rate.
 * Returns a decimal (0.54 = 54% APR); null when inputs can't produce one.
 */
export function effectiveAprEquivalent(
  fundedCents: number,
  paymentCents: number,
  totalPayments: number,
  periodsPerYear: number,
): number | null {
  if (fundedCents <= 0 || paymentCents <= 0 || totalPayments <= 0) return null;
  const totalPaid = paymentCents * totalPayments;
  if (totalPaid <= fundedCents) return 0;

  const presentValue = (rate: number) => {
    let pv = 0;
    for (let k = 1; k <= totalPayments; k++) {
      pv += paymentCents / Math.pow(1 + rate, k);
    }
    return pv;
  };

  let lo = 0;
  let hi = 1; // 100% per period is far beyond any real advance
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (presentValue(mid) > fundedCents) lo = mid;
    else hi = mid;
  }
  const periodRate = (lo + hi) / 2;
  return Math.pow(1 + periodRate, periodsPerYear) - 1;
}
