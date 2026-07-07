import { describe, expect, it } from 'vitest';
import { effectiveAprEquivalent } from '../src/lib/finance';

describe('effectiveAprEquivalent', () => {
  it('returns 0 when total paid equals the advance (free money)', () => {
    expect(effectiveAprEquivalent(100_000_00, 10_000_00, 10, 52)).toBe(0);
  });

  it('returns null for degenerate inputs', () => {
    expect(effectiveAprEquivalent(0, 100, 10, 52)).toBeNull();
    expect(effectiveAprEquivalent(100, 0, 10, 52)).toBeNull();
    expect(effectiveAprEquivalent(100, 100, 0, 52)).toBeNull();
  });

  it('matches a hand-checked simple case: 10% per period over one period', () => {
    // borrow 100, pay back 110 in one payment one period later, 1 period/year
    const apr = effectiveAprEquivalent(100_00, 110_00, 1, 1);
    expect(apr).toBeCloseTo(0.1, 5);
  });

  it('annualizes the period rate: 10% over one month ≈ 214% APR', () => {
    const apr = effectiveAprEquivalent(100_00, 110_00, 1, 12);
    expect(apr).toBeCloseTo(Math.pow(1.1, 12) - 1, 4);
  });

  it('demo position (150k funded, 2,875 weekly × 72) lands in a plausible MCA range', () => {
    const apr = effectiveAprEquivalent(150_000_00, 2_875_00, 72, 52);
    expect(apr).not.toBeNull();
    // 38% total cost over ~17 months, declining balance → roughly 50–60% APR
    expect(apr!).toBeGreaterThan(0.4);
    expect(apr!).toBeLessThan(0.7);
  });

  it('is monotonic: faster repayment of the same total = higher APR', () => {
    const slow = effectiveAprEquivalent(150_000_00, 2_875_00, 72, 52)!;
    const fast = effectiveAprEquivalent(150_000_00, 5_750_00, 36, 52)!;
    expect(fast).toBeGreaterThan(slow);
  });
});
