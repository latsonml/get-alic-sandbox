'use client';

import { motion, useReducedMotion } from 'framer-motion';

/** Satisfying check-draw for success moments (payment, connect, email sent). */
export function SuccessCheck({ size = 64 }: { size?: number }) {
  const reduced = useReducedMotion();
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      initial={reduced ? false : { scale: 0.8, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 400, damping: 22 }}
    >
      <circle cx="32" cy="32" r="30" fill="var(--color-brand-soft)" opacity="0.6" />
      <motion.path
        d="M20 33.5 L28.5 42 L45 24"
        fill="none"
        stroke="var(--color-ink)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduced ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.45, delay: 0.15, ease: 'easeOut' }}
      />
    </motion.svg>
  );
}
