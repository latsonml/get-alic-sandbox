'use client';

import { useCallback, useRef } from 'react';
import { cn } from '@/lib/utils';

export interface ChipOption<T extends string | number | boolean> {
  label: string;
  value: T;
}

interface ChipRadioGroupProps<T extends string | number | boolean> {
  name: string;
  label: string;
  options: ChipOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  columns?: 2 | 4;
  helperText?: string;
  hint?: string;
}

export function ChipRadioGroup<T extends string | number | boolean>({
  name,
  label,
  options,
  value,
  onChange,
  columns = 2,
  helperText,
  hint,
}: ChipRadioGroupProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent, index: number) => {
      const cols = columns;
      let next = index;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        next = (index + 1) % options.length;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        next = (index - 1 + options.length) % options.length;
      } else if (e.key === 'Home') {
        e.preventDefault();
        next = 0;
      } else if (e.key === 'End') {
        e.preventDefault();
        next = options.length - 1;
      } else {
        return;
      }
      refs.current[next]?.focus();
      onChange(options[next].value);
    },
    [columns, onChange, options],
  );

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-ink">{label}</legend>
      {helperText && <p className="text-xs text-ink-muted">{helperText}</p>}
      <div
        role="radiogroup"
        aria-label={label}
        className={cn(
          'grid gap-2',
          columns === 2 && 'grid-cols-2',
          columns === 4 && 'grid-cols-2 sm:grid-cols-4',
        )}
      >
        {options.map((opt, index) => {
          const selected = value === opt.value;
          return (
            <button
              key={`${name}-${String(opt.value)}`}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              name={name}
              onClick={() => onChange(opt.value)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={cn(
                'rounded-xl border px-3 py-[9px] text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2',
                selected
                  ? 'border-2 border-brand bg-brand-soft/40 font-medium text-ink'
                  : 'border-stroke bg-white text-ink-muted hover:bg-offwhite hover:text-ink',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {hint && <p className="text-xs text-ink-muted">{hint}</p>}
    </fieldset>
  );
}
