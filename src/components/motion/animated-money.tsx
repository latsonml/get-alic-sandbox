'use client';

import { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { cn, formatCents } from '@/lib/utils';

/**
 * Money value that counts up (~400ms ease-out) in tabular figures.
 * Server-renders the final value (real HTML, no hydration mismatch, no flash
 * of $0), then animates from 0 after mount; later prop changes animate from
 * the current displayed value.
 */
export function AnimatedMoney({
  cents,
  showCents = true,
  className,
}: {
  cents: number;
  showCents?: boolean;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(cents);
  const mountedRef = useRef(false);
  const displayRef = useRef(cents);
  displayRef.current = display;

  useEffect(() => {
    if (reduced) {
      setDisplay(cents);
      return;
    }
    const from = mountedRef.current ? displayRef.current : 0;
    mountedRef.current = true;
    const controls = animate(from, cents, {
      duration: 0.4,
      ease: 'easeOut',
      onUpdate: (v) => setDisplay(v),
    });
    return () => controls.stop();
  }, [cents, reduced]);

  return (
    <span className={cn('money', className)}>
      {formatCents(Math.round(display), { showCents })}
    </span>
  );
}
