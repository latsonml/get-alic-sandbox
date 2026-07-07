import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getEntitlements } from '@/lib/entitlements/server';

/**
 * GET /api/entitlements[?orgId=…]
 * Returns the resolved entitlements for the caller's org (default org when
 * orgId is omitted). Membership is verified before resolution.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const requestedOrgId = request.nextUrl.searchParams.get('orgId');

  // RLS on organization_members guarantees we only see the caller's rows.
  const membershipQuery = supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user.id);
  const { data: memberships } = requestedOrgId
    ? await membershipQuery.eq('organization_id', requestedOrgId)
    : await membershipQuery.limit(1);

  const orgId = memberships?.[0]?.organization_id;
  if (!orgId) {
    return NextResponse.json({ error: 'no_organization' }, { status: 404 });
  }

  const entitlements = await getEntitlements(orgId);
  return NextResponse.json({ orgId, entitlements });
}
