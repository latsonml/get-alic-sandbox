import { describe, expect, it } from 'vitest';
import {
  EMPTY_ANSWERS,
  composePlanIntro,
  recommendPlan,
  stepIndex,
} from '../src/lib/onboarding';

describe('recommendPlan', () => {
  it('3+ advances → premium', () => {
    const rec = recommendPlan({ ...EMPTY_ANSWERS, mcaCount: 3 });
    expect(rec.plan).toBe('premium');
  });

  it('1 advance + modeling → pro', () => {
    const rec = recommendPlan({
      ...EMPTY_ANSWERS,
      mcaCount: 1,
      modelsHiring: true,
    });
    expect(rec.plan).toBe('pro');
  });

  it('1 advance without modeling → starter', () => {
    expect(
      recommendPlan({ ...EMPTY_ANSWERS, mcaCount: 1, modelsHiring: false }).plan,
    ).toBe('starter');
  });

  it('modeling alone without advances → starter', () => {
    expect(
      recommendPlan({ ...EMPTY_ANSWERS, mcaCount: 0, modelsHiring: true }).plan,
    ).toBe('starter');
  });

  it('plain invoicing business → starter', () => {
    const rec = recommendPlan({
      sendsInvoices: true,
      mcaCount: 0,
      modelsHiring: false,
    });
    expect(rec.plan).toBe('starter');
  });

  it('unanswered questionnaire defaults to starter', () => {
    expect(recommendPlan(EMPTY_ANSWERS).plan).toBe('starter');
  });

  it('premium outranks pro when 3+ advances and modeling', () => {
    const rec = recommendPlan({ ...EMPTY_ANSWERS, mcaCount: 3, modelsHiring: true });
    expect(rec.plan).toBe('premium');
  });
});

describe('composePlanIntro', () => {
  it('personalizes from invoice and MCA answers', () => {
    const intro = composePlanIntro({
      sendsInvoices: true,
      mcaCount: 1,
      modelsHiring: false,
    });
    expect(intro.toLowerCase()).toContain('because');
    expect(intro.toLowerCase()).toContain('invoice');
    expect(intro.toLowerCase()).toContain('starter');
  });
});

describe('stepIndex', () => {
  it('maps known steps and defaults unknown to 0', () => {
    expect(stepIndex('company')).toBe(0);
    expect(stepIndex('questionnaire')).toBe(1);
    expect(stepIndex('plan')).toBe(2);
    expect(stepIndex('integrations')).toBe(3);
    expect(stepIndex('bogus')).toBe(0);
  });
});
