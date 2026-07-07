'use client';

import { useId, useState } from 'react';
import { INDUSTRY_OPTIONS } from '@/lib/onboarding';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';

interface IndustryComboboxProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function IndustryCombobox({ id, value, onChange, disabled }: IndustryComboboxProps) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const filtered = INDUSTRY_OPTIONS.filter((opt) =>
    opt.toLowerCase().includes(value.trim().toLowerCase()),
  );

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Industry</Label>
      <div className="relative">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          list={listId}
          disabled={disabled}
          value={value}
          placeholder="Select or type your industry"
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          className={cn(
            'flex h-10 w-full rounded-xl border border-stroke bg-white px-3 py-2 text-sm',
            'placeholder:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-50',
          )}
        />
        {open && filtered.length > 0 && (
          <ul
            id={listId}
            role="listbox"
            className="absolute z-10 mt-1 max-h-40 w-full overflow-auto rounded-xl border border-stroke bg-white py-1 shadow-sm"
          >
            {filtered.map((opt) => (
              <li key={opt} role="option" aria-selected={value === opt}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left text-sm hover:bg-offwhite focus-visible:bg-offwhite focus-visible:outline-none"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(opt);
                    setOpen(false);
                  }}
                >
                  {opt}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
