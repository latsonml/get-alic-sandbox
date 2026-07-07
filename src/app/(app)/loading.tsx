/** Route-level skeleton with shimmer — shown during server-component loads. */
export default function AppLoading() {
  return (
    <div className="animate-pulse space-y-6" aria-busy aria-label="Loading">
      <div className="space-y-2">
        <div className="h-8 w-56 rounded-lg bg-stroke/70" />
        <div className="h-4 w-80 rounded bg-stroke/50" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-64 rounded-2xl border border-stroke bg-white p-6 lg:col-span-7">
          <div className="h-4 w-32 rounded bg-stroke/60" />
          <div className="mt-4 h-9 w-44 rounded-lg bg-stroke/60" />
          <div className="mt-6 h-14 rounded-xl bg-stroke/30" />
          <div className="mt-5 space-y-2.5">
            <div className="h-4 rounded bg-stroke/40" />
            <div className="h-4 rounded bg-stroke/40" />
          </div>
        </div>
        <div className="h-64 rounded-2xl border border-stroke bg-white p-6 lg:col-span-5">
          <div className="h-4 w-28 rounded bg-stroke/60" />
          <div className="mt-4 grid grid-cols-2 gap-4">
            <div className="h-12 rounded-lg bg-stroke/40" />
            <div className="h-12 rounded-lg bg-stroke/40" />
          </div>
          <div className="mt-5 h-28 rounded-xl bg-stroke/30" />
        </div>
        <div className="h-48 rounded-2xl border border-stroke bg-white lg:col-span-7" />
        <div className="h-48 rounded-2xl border border-stroke bg-white lg:col-span-5" />
      </div>
    </div>
  );
}
