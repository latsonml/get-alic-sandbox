'use client';

import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[app] route error', error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stroke bg-white px-6 py-20 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-danger/10">
        <TriangleAlert className="h-6 w-6 text-danger" aria-hidden />
      </div>
      <h2 className="mt-4 text-base font-semibold">Something went wrong loading this page</h2>
      <p className="mt-1.5 max-w-sm text-sm text-ink-muted">
        Your data is safe — this was a display error, and it&apos;s been logged.
        {error.digest && <span className="money block text-xs opacity-60">ref {error.digest}</span>}
      </p>
      <Button variant="primary" className="mt-6" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
