'use client';

import { motion, useReducedMotion } from 'framer-motion';

/** Animated SVG progress ring (payoff progress, setup checklist, …). */
export function ProgressRing({
  fraction,
  size = 72,
  strokeWidth = 7,
  label,
}: {
  fraction: number; // 0..1
  size?: number;
  strokeWidth?: number;
  label?: string;
}) {
  const reduced = useReducedMotion();
  const clamped = Math.max(0, Math.min(1, fraction));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="relative inline-flex items-center justify-center">
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-stroke)"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-brand)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={reduced ? false : { strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: circumference * (1 - clamped) }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        />
      </svg>
      <span className="money absolute text-sm font-semibold">
        {label ?? `${Math.round(clamped * 100)}%`}
      </span>
    </div>
  );
}
