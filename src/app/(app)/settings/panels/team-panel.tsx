'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface TeamMember {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'member';
  isSelf: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function TeamPanel({
  members,
  canManage,
  onDirtyChange,
}: {
  members: TeamMember[];
  canManage: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>('member');
  const [busy, setBusy] = useState(false);

  const emailValid = EMAIL_RE.test(email.trim());

  useEffect(() => {
    onDirtyChange(email.trim().length > 0);
  }, [email, onDirtyChange]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/team/add', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), role }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      toast.error(
        body.error === 'user_not_found'
          ? 'No Alic account with that email — ask them to sign up first.'
          : body.error === 'already_member'
            ? 'Already on the team.'
            : 'Could not add the member.',
      );
      return;
    }
    setEmail('');
    toast.success('Member added.');
    router.refresh();
  }

  async function changeRole(m: TeamMember, next: string) {
    const supabase = createClient();
    const { error } = await supabase
      .from('organization_members')
      .update({ role: next })
      .eq('id', m.membershipId);
    if (error) {
      toast.error(
        error.message.includes('owner')
          ? 'An organization needs at least one owner.'
          : 'Could not change the role.',
      );
      return;
    }
    toast.success('Role updated.');
    router.refresh();
  }

  async function remove(m: TeamMember) {
    if (!window.confirm(`Remove ${m.name || m.email} from the organization?`)) return;
    const supabase = createClient();
    const { error } = await supabase
      .from('organization_members')
      .delete()
      .eq('id', m.membershipId);
    if (error) {
      toast.error(
        error.message.includes('owner')
          ? 'An organization needs at least one owner.'
          : 'Could not remove them.',
      );
      return;
    }
    toast.success('Removed.');
    router.refresh();
  }

  return (
    <div>
      <h2 className="text-sm font-semibold">Team members · {members.length}</h2>

      <ul className="mt-2 divide-y divide-stroke/70">
        {members.map((m) => (
          <li key={m.membershipId} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                {m.name || m.email}
                {m.isSelf && <span className="ml-1.5 text-xs text-ink-muted">(you)</span>}
              </p>
              {m.name && <p className="truncate text-xs text-ink-muted">{m.email}</p>}
            </div>
            {canManage && !m.isSelf ? (
              <span className="flex shrink-0 items-center gap-2">
                <select
                  value={m.role}
                  onChange={(e) => changeRole(m, e.target.value)}
                  className="h-8 rounded-lg border border-stroke bg-white px-2 text-xs capitalize"
                  aria-label={`Role for ${m.email}`}
                >
                  <option value="owner">Owner</option>
                  <option value="admin">Admin</option>
                  <option value="member">Member</option>
                </select>
                <button
                  onClick={() => remove(m)}
                  className="text-xs text-ink-muted underline-offset-2 hover:text-danger hover:underline"
                >
                  Remove
                </button>
              </span>
            ) : (
              <span className="shrink-0 rounded-full border border-stroke px-2.5 py-0.5 text-xs capitalize text-ink-muted">
                {m.role}
              </span>
            )}
          </li>
        ))}
      </ul>

      {canManage && (
        <form
          onSubmit={add}
          className="mt-4 flex flex-col gap-2 border-t border-stroke pt-4 sm:flex-row sm:items-center"
        >
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="flex-1"
            aria-label="Teammate email"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as 'admin' | 'member')}
            className="h-10 rounded-xl border border-stroke bg-white px-2 text-sm"
            aria-label="New member role"
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
          <Button type="submit" variant="secondary" size="md" disabled={busy || !emailValid}>
            {busy ? 'Sending…' : 'Send invite'}
          </Button>
        </form>
      )}
    </div>
  );
}
