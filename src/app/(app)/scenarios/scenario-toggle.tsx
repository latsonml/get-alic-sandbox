'use client';

import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

/**
 * Scenario on/off switch. Recompute is instant and client-side (the
 * workbench re-runs the engine on toggle); persistence is fire-and-forget.
 */
export function ScenarioToggle({
  id,
  enabled,
  onLocalChange,
}: {
  id: string;
  enabled: boolean;
  onLocalChange?: (v: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const [on, setOn] = useState(enabled);

  async function toggle() {
    const next = !on;
    setOn(next);
    onLocalChange?.(next);
    const supabase = createClient();
    const { error } = await supabase.from('scenarios').update({ is_enabled: next }).eq('id', id);
    if (error) {
      setOn(!next);
      onLocalChange?.(!next);
    }
  }

  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={toggle}
      className={cn(
        'relative flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full px-0.5 transition-colors',
        on ? 'bg-brand justify-end' : 'bg-stroke justify-start',
      )}
    >
      <motion.span
        layout={!reduced}
        transition={{ type: 'spring', stiffness: 600, damping: 35 }}
        className="h-5 w-5 rounded-full bg-white shadow-sm"
      />
    </button>
  );
}
