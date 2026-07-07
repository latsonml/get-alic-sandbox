'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Banknote,
  Bell,
  FileText,
  HandCoins,
  Landmark,
  LayoutDashboard,
  Receipt,
  Settings,
  SlidersHorizontal,
  TrendingUp,
  X,
} from 'lucide-react';
import { useUiStore } from '@/lib/stores/ui';
import { AlicLogo } from '@/components/foundations/alic-logo';
import { SupportEmailButton } from '@/components/support-email-button';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/forecast', label: 'Forecast', icon: TrendingUp },
  { href: '/accounts', label: 'Accounts', icon: Landmark },
  { href: '/invoices', label: 'Invoices', icon: FileText },
  { href: '/bills', label: 'Bills', icon: Receipt },
  { href: '/scenarios', label: 'Scenarios', icon: SlidersHorizontal },
  { href: '/advances', label: 'Advances', icon: Banknote },
  { href: '/financing', label: 'Financing', icon: HandCoins },
  { href: '/alerts', label: 'Alerts', icon: Bell },
  { href: '/settings', label: 'Settings', icon: Settings },
];

function SupportNavItem({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <SupportEmailButton
      label="Support"
      onAfterClick={onNavigate}
      className={cn(
        'relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-ink-muted transition-colors outline-none',
        'hover:bg-white/70 hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2',
      )}
      copiedClassName="font-medium text-brand"
    />
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-1 flex-col gap-0.5 px-3">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className={cn(
              'relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors',
              active ? 'font-medium text-ink' : 'text-ink-muted hover:bg-white/70 hover:text-ink',
            )}
          >
            {active && (
              <motion.span
                layoutId="nav-pill"
                className="absolute inset-0 rounded-xl border border-stroke bg-white"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
              />
            )}
            <Icon className="relative z-10 h-4 w-4" aria-hidden />
            <span className="relative z-10">{label}</span>
          </Link>
        );
      })}
      <SupportNavItem onNavigate={onNavigate} />
    </nav>
  );
}

function Wordmark() {
  return (
    <div className="flex items-center gap-2 px-6 pb-6 pt-6">
      <AlicLogo height="sm" theme="onLight" />
    </div>
  );
}

export function Sidebar() {
  const { sidebarOpen, setSidebarOpen } = useUiStore();
  const reduced = useReducedMotion();

  return (
    <>
      {/* desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-stroke bg-offwhite lg:flex">
        <Wordmark />
        <NavList />
        <p className="px-6 py-5 text-[11px] leading-relaxed text-ink-muted/70">
          Know your runway, always.
        </p>
      </aside>

      {/* mobile drawer */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.button
              aria-label="Close menu"
              className="fixed inset-0 z-40 bg-ink/25 lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSidebarOpen(false)}
            />
            <motion.aside
              className="fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-stroke bg-offwhite lg:hidden"
              initial={reduced ? false : { x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ type: 'spring', stiffness: 400, damping: 40 }}
            >
              <div className="flex items-center justify-between pr-4">
                <Wordmark />
                <button
                  onClick={() => setSidebarOpen(false)}
                  className="rounded-lg p-2 text-ink-muted hover:bg-white/70"
                  aria-label="Close menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <NavList onNavigate={() => setSidebarOpen(false)} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
