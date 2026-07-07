import Link from 'next/link';
import { relativeTime } from '@/lib/format';
import { ModuleCard } from './module-card';

interface ActivityItem {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
}

export function ActivityCard({ items }: { items: ActivityItem[] }) {
  return (
    <ModuleCard title="Recent activity" href="/alerts" hrefLabel="Alerts">
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-muted">
          Activity from syncs, chases, and reconciliations shows up here.
        </p>
      ) : (
        <ul className="divide-y divide-stroke/70">
          {items.map((n) => (
            <li key={n.id}>
              <Link
                href={n.link ?? '#'}
                className="-mx-2 flex items-baseline justify-between gap-4 rounded-lg px-2 py-3 transition-colors hover:bg-offwhite/70"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{n.title}</p>
                  {n.body && <p className="mt-0.5 truncate text-xs text-ink-muted">{n.body}</p>}
                </div>
                <span className="shrink-0 text-xs text-ink-muted/80">{relativeTime(n.created_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ModuleCard>
  );
}
