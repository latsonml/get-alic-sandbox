'use client';

import { useEffect } from 'react';
import { identifyPosthogOrganization } from '@/lib/analytics/posthog-auth';

/** Syncs the active org to PostHog group analytics (app shell only). */
export function PostHogOrgSync({
  orgId,
  orgName,
}: {
  orgId: string | null;
  orgName: string | null;
}) {
  useEffect(() => {
    if (!orgId) return;
    identifyPosthogOrganization(orgId, orgName);
  }, [orgId, orgName]);

  return null;
}
