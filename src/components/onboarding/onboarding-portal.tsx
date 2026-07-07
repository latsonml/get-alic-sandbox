'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

interface OnboardingPortalProps {
  children: React.ReactNode;
  exiting?: boolean;
}

/** Fixed viewport scrim + centered modal host — portaled to document.body. */
export function OnboardingPortal({ children, exiting = false }: OnboardingPortalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mounted]);

  if (!mounted) return null;

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center max-sm:items-stretch',
        'p-0 sm:p-6',
        'bg-[rgba(0,0,0,0.38)] backdrop-blur-[4px]',
        'transition-[opacity,backdrop-filter] duration-[450ms] ease-out',
        exiting && 'pointer-events-none opacity-0 backdrop-blur-none',
      )}
    >
      {children}
    </div>,
    document.body,
  );
}
