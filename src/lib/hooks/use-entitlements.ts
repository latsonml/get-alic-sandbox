'use client';

import { useQuery } from '@tanstack/react-query';
import type { Entitlements } from '@/lib/entitlements';

interface EntitlementsResponse {
  orgId: string;
  entitlements: Entitlements;
}

/**
 * Client-side entitlements. All UI gating (feature locks, limit prompts,
 * dunning banners) reads from this hook — never from plan names.
 */
export function useEntitlements(orgId?: string) {
  return useQuery<EntitlementsResponse>({
    queryKey: ['entitlements', orgId ?? 'default'],
    queryFn: async () => {
      const params = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
      const res = await fetch(`/api/entitlements${params}`);
      if (!res.ok) throw new Error('failed to load entitlements');
      return res.json();
    },
    staleTime: 60_000,
  });
}
