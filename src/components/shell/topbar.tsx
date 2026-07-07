'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Menu } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useUiStore } from '@/lib/stores/ui';
import { relativeTime } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface TopbarNotification {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

interface TopbarProps {
  orgName: string;
  statusChip: { label: string; tone: 'demo' | 'live' | 'warning' | 'danger' };
  userName: string;
  userEmail: string;
  notifications: TopbarNotification[];
}

const CHIP_STYLES: Record<TopbarProps['statusChip']['tone'], string> = {
  demo: 'bg-accent-pink/12 text-accent-pink border border-accent-pink/30',
  live: 'bg-brand-soft/60 text-ink border border-brand/30',
  warning: 'bg-warning/12 text-warning border border-warning/30',
  danger: 'bg-danger/10 text-danger border border-danger/30',
};

function useOutsideClose(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);
  return ref;
}

function NotificationBell({ notifications }: { notifications: TopbarNotification[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(() => setOpen(false));
  const unread = notifications.filter((n) => !n.read_at).length;

  async function markAllRead() {
    const supabase = createClient();
    const ids = notifications.filter((n) => !n.read_at).map((n) => n.id);
    if (ids.length) {
      await supabase
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .in('id', ids);
      router.refresh();
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-xl p-2 text-ink-muted transition-colors hover:bg-offwhite hover:text-ink"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-brand ring-2 ring-white" />
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-stroke bg-white shadow-lg shadow-ink/5"
          >
            <div className="flex items-center justify-between border-b border-stroke px-4 py-3">
              <p className="text-sm font-semibold">Notifications</p>
              {unread > 0 && (
                <button
                  onClick={markAllRead}
                  className="text-xs font-medium text-ink-muted hover:text-ink"
                >
                  Mark all read
                </button>
              )}
            </div>
            <div className="max-h-96 overflow-y-auto">
              {notifications.length === 0 && (
                <p className="px-4 py-8 text-center text-sm text-ink-muted">
                  Nothing yet — alerts and activity land here.
                </p>
              )}
              {notifications.map((n) => (
                <Link
                  key={n.id}
                  href={n.link ?? '#'}
                  onClick={() => setOpen(false)}
                  className="block border-b border-stroke/60 px-4 py-3 transition-colors last:border-0 hover:bg-offwhite/70"
                >
                  <div className="flex items-start gap-2">
                    {!n.read_at && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />}
                    <div className={cn(!n.read_at ? '' : 'opacity-70')}>
                      <p className="text-sm font-medium leading-snug">{n.title}</p>
                      {n.body && <p className="mt-0.5 text-xs text-ink-muted">{n.body}</p>}
                      <p className="mt-1 text-[11px] text-ink-muted/70">{relativeTime(n.created_at)}</p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function UserMenu({ name, email }: { name: string; email: string }) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(() => setOpen(false));
  const initials =
    name
      .split(' ')
      .map((p) => p[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || email[0]?.toUpperCase() || '?';

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-xs font-semibold text-white transition-opacity hover:opacity-85"
        aria-label="Account menu"
      >
        {initials}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-stroke bg-white shadow-lg shadow-ink/5"
          >
            <div className="border-b border-stroke px-4 py-3">
              <p className="truncate text-sm font-medium">{name || 'Account'}</p>
              <p className="truncate text-xs text-ink-muted">{email}</p>
            </div>
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="block px-4 py-2.5 text-sm text-ink-muted transition-colors hover:bg-offwhite hover:text-ink"
            >
              Settings
            </Link>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="w-full px-4 py-2.5 text-left text-sm text-ink-muted transition-colors hover:bg-offwhite hover:text-ink"
              >
                Sign out
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Topbar({ orgName, statusChip, userName, userEmail, notifications }: TopbarProps) {
  const setSidebarOpen = useUiStore((s) => s.setSidebarOpen);

  return (
    <header className="sticky top-0 z-20 border-b border-stroke bg-white/85 backdrop-blur">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        <button
          onClick={() => setSidebarOpen(true)}
          className="rounded-xl p-2 text-ink-muted hover:bg-offwhite lg:hidden"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-sm font-semibold">{orgName}</span>
          <span
            className={cn(
              'hidden whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium sm:inline-flex',
              CHIP_STYLES[statusChip.tone],
            )}
          >
            {statusChip.label}
          </span>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <NotificationBell notifications={notifications} />
          <UserMenu name={userName} email={userEmail} />
        </div>
      </div>
    </header>
  );
}
