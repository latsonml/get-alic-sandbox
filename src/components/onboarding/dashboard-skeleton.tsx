/** Static dashboard placeholder — blurred behind onboarding; no data, no interaction. */
export function DashboardSkeleton({ className }: { className?: string }) {
  const navRows = ['Dashboard', 'Forecast', 'Accounts', 'Invoices', 'Bills'];

  return (
    <div className={className} aria-hidden="true" inert>
      <div className="flex min-h-screen">
        <aside className="hidden w-60 shrink-0 border-r border-stroke bg-white lg:block">
          <div className="px-6 pb-6 pt-6">
            <div className="h-7 w-28 rounded-lg bg-stroke/60" />
          </div>
          <nav className="space-y-1 px-3">
            {navRows.map((_, i) => (
              <div key={i} className="flex items-center gap-3 rounded-xl px-3 py-2">
                <div className="h-4 w-4 rounded bg-stroke/50" />
                <div
                  className="h-3 rounded bg-stroke/40"
                  style={{ width: `${56 + (i % 3) * 12}%` }}
                />
              </div>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 flex-1 bg-offwhite">
          <div className="h-16 border-b border-stroke bg-white/85 px-6">
            <div className="flex h-full items-center justify-between">
              <div className="h-4 w-32 rounded bg-stroke/50" />
              <div className="h-8 w-8 rounded-full bg-stroke/40" />
            </div>
          </div>

          <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
            <div className="space-y-2">
              <div className="h-8 w-56 rounded-lg bg-stroke/70" />
              <div className="h-4 w-80 rounded bg-stroke/50" />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-2xl border border-stroke bg-white p-5">
                  <div className="h-3 w-20 rounded bg-stroke/50" />
                  <div className="mt-3 h-8 w-24 rounded-lg bg-stroke/60" />
                  <div className="mt-4 h-2 w-full rounded-full bg-stroke/30" />
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-stroke bg-white p-6">
              <div className="h-4 w-36 rounded bg-stroke/50" />
              <div className="mt-6 flex h-32 items-end gap-2">
                {[40, 55, 48, 72, 65, 80, 58, 90, 70, 85, 62, 78].map((h, i) => (
                  <div
                    key={i}
                    className="min-w-0 flex-1 rounded-t bg-brand/70"
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="h-48 rounded-2xl border border-stroke bg-white p-6">
                <div className="h-4 w-28 rounded bg-stroke/50" />
                <div className="mt-4 space-y-2.5">
                  <div className="h-3 rounded bg-stroke/40" />
                  <div className="h-3 w-4/5 rounded bg-stroke/40" />
                  <div className="h-3 w-3/5 rounded bg-stroke/40" />
                </div>
              </div>
              <div className="h-48 rounded-2xl border border-stroke bg-white p-6">
                <div className="h-4 w-32 rounded bg-stroke/50" />
                <div className="mt-4 space-y-2.5">
                  <div className="h-3 rounded bg-stroke/40" />
                  <div className="h-3 w-4/5 rounded bg-stroke/40" />
                  <div className="h-3 w-2/3 rounded bg-stroke/40" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
