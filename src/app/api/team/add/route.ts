import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireOrg } from '@/lib/server/require-org';

/**
 * POST /api/team/add { email, role } — add an existing Alic user to the org.
 * (Email invitations for not-yet-registered users are a later nicety; this
 * covers the multi-user org requirement honestly.)
 */
export async function POST(request: NextRequest) {
  const { ctx, error } = await requireOrg({ requireAdmin: true });
  if (error) return error;

  const { email, role } = (await request.json().catch(() => ({}))) as {
    email?: string;
    role?: 'admin' | 'member';
  };
  if (!email || !['admin', 'member'].includes(role ?? '')) {
    return NextResponse.json({ error: 'email and role (admin|member) required' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from('profiles')
    .select('id, email')
    .ilike('email', email)
    .maybeSingle();
  if (!profile) {
    return NextResponse.json(
      { error: 'user_not_found', hint: 'Ask them to sign up at the app first, then add them here.' },
      { status: 404 },
    );
  }

  const { error: insertError } = await admin.from('organization_members').insert({
    organization_id: ctx.orgId,
    user_id: profile.id,
    role,
  });
  if (insertError) {
    return NextResponse.json(
      { error: insertError.message.includes('duplicate') ? 'already_member' : insertError.message },
      { status: 409 },
    );
  }

  await admin.from('audit_log').insert({
    organization_id: ctx.orgId,
    actor_user_id: ctx.userId,
    action: 'member.added',
    target_type: 'user',
    target_id: profile.id,
    metadata: { email: profile.email, role },
  });
  return NextResponse.json({ ok: true });
}
