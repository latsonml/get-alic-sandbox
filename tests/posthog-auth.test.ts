import type { User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  identifyPosthogOrganization,
  identifyPosthogUser,
  resetPosthogUser,
} from '@/lib/analytics/posthog-auth';

const identifyMock = vi.fn();
const resetMock = vi.fn();
const groupMock = vi.fn();

const testUser = {
  id: 'user-123',
  email: 'owner@example.com',
  user_metadata: {
    full_name: 'Olivia Rhye',
  },
} as unknown as User;

describe('posthog-auth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('window', {
      posthog: {
        identify: identifyMock,
        reset: resetMock,
        group: groupMock,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('identifies the Supabase user in PostHog', () => {
    identifyPosthogUser(testUser);

    expect(identifyMock).toHaveBeenCalledWith('user-123', {
      email: 'owner@example.com',
      name: 'Olivia Rhye',
    });
  });

  it('resets PostHog on sign-out', () => {
    resetPosthogUser();

    expect(resetMock).toHaveBeenCalledTimes(1);
  });

  it('groups the active organization in PostHog', () => {
    identifyPosthogOrganization('org-456', 'Acme Plumbing');

    expect(groupMock).toHaveBeenCalledWith('organization', 'org-456', {
      name: 'Acme Plumbing',
    });
  });

  it('no-ops when PostHog is not loaded', () => {
    vi.stubGlobal('window', {});

    identifyPosthogUser(testUser);
    resetPosthogUser();
    identifyPosthogOrganization('org-456', 'Acme Plumbing');

    expect(identifyMock).not.toHaveBeenCalled();
    expect(resetMock).not.toHaveBeenCalled();
    expect(groupMock).not.toHaveBeenCalled();
  });
});
