'use client';

import { useRef } from 'react';
import { cn } from '@/lib/utils';
import { SETTINGS_TABS, type SettingsTabId } from './tabs-config';

/** Underline-style settings tab bar: tablist semantics + arrow-key navigation. */
export function SettingsTabBar({
  active,
  dirty,
  onSelect,
}: {
  active: SettingsTabId;
  dirty: Partial<Record<SettingsTabId, boolean>>;
  onSelect: (id: SettingsTabId) => void;
}) {
  const refs = useRef<Partial<Record<SettingsTabId, HTMLButtonElement | null>>>({});

  function onKeyDown(e: React.KeyboardEvent) {
    const idx = SETTINGS_TABS.findIndex((t) => t.id === active);
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % SETTINGS_TABS.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = SETTINGS_TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    const id = SETTINGS_TABS[next].id;
    onSelect(id);
    refs.current[id]?.focus();
  }

  return (
    <div className="mb-8 border-b border-stroke">
      <div
        role="tablist"
        aria-label="Settings sections"
        onKeyDown={onKeyDown}
        className="-mb-px flex gap-6 overflow-x-auto"
      >
        {SETTINGS_TABS.map((t) => {
          const selected = t.id === active;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelect(t.id)}
              className={cn(
                'flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 text-sm font-medium transition-colors',
                selected
                  ? 'border-ink text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink',
              )}
            >
              {t.label}
              {dirty[t.id] && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-ink/70"
                  aria-label="Unsaved changes"
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
