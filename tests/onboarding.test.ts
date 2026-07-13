import { describe, expect, it } from 'vitest';
import { ONBOARDING_STEPS, stepIndex } from '../src/lib/onboarding';

describe('onboarding steps', () => {
  it('is a two-step flow: company → connect accounts', () => {
    expect(ONBOARDING_STEPS).toEqual(['company', 'integrations']);
  });
});

describe('stepIndex', () => {
  it('maps known steps and defaults unknown to 0', () => {
    expect(stepIndex('company')).toBe(0);
    expect(stepIndex('integrations')).toBe(1);
    // legacy/removed steps and anything unrecognized fall back to the first step
    expect(stepIndex('questionnaire')).toBe(0);
    expect(stepIndex('plan')).toBe(0);
    expect(stepIndex('bogus')).toBe(0);
  });
});
