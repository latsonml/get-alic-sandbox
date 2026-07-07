'use client';

import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface FilterOption {
  id: string;
  label: string;
}

/** Search input + filter chips shown above data tables. */
export function TableFilterBar({
  search,
  onSearchChange,
  searchPlaceholder,
  filters,
  activeFilter,
  onFilterChange,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  filters: FilterOption[];
  activeFilter: string;
  onFilterChange: (id: string) => void;
}) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative w-full sm:max-w-xs">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted/60"
          aria-hidden
        />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="h-9 w-full rounded-xl border border-stroke bg-white pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted/60 focus-visible:border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => onFilterChange(f.id)}
            aria-pressed={activeFilter === f.id}
            className={cn(
              'rounded-full border px-3 py-1 text-xs transition-colors',
              activeFilter === f.id
                ? 'border-ink bg-ink font-medium text-white'
                : 'border-stroke bg-white text-ink-muted hover:text-ink',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}
