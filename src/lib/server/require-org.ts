import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getEntitlements } from '@/lib/entitlements/server';
import type { Entitlements } from '@/lib/entitlements';

export interface RouteOrgContext {
  userId: string;
  email: string;
  orgId: string;
  role: 'owner' | 'admin' | 'member';
  entitlements: Entitlements;
}

/**
 * Auth + membership + entitlements guard for API routes. Returns a context or
 * a ready-to-return error response. Pass requireIntegrations to gate routes
 * that spend money per account (Plaid/Heron/QBO) — demo orgs get an upgrade
 * pointer, never a bare error.
 */
export async function requireOrg(opts: {
  requireIntegrations?: boolean;
  requireAdmin?: boolean;
} = {}): Promise<{ ctx: RouteOrgContext; error: null } | { ctx: null; error: NextResponse }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ctx: null, error: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) };
  }

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id, role')
    .limit(1)
    .maybeSingle();
  if (!membership) {
    return { ctx: null, error: NextResponse.json({ error: 'no_organization' }, { status: 404 }) };
  }

  if (opts.requireAdmin && membership.role === 'member') {
    return { ctx: null, error: NextResponse.json({ error: 'admin_required' }, { status: 403 }) };
  }

  const entitlements = await getEntitlements(membership.organization_id);
  if (opts.requireIntegrations && !entitlements.integrationsEnabled) {
    return {
      ctx: null,
      error: NextResponse.json(
        { error: 'integrations_locked', upgrade: '/upgrade' },
        { status: 402 },
      ),
    };
  }

  return {
    ctx: {
      userId: user.id,
      email: user.email ?? '',
      orgId: membership.organization_id,
      role: membership.role,
      entitlements,
    },
    error: null,
  };
}
