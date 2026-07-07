/** Staggered white blocks along the auth panel seam (reference: split auth layouts). */
export function AuthPanelEdgeBlocks() {
  return (
    <div
      className="pointer-events-none absolute inset-y-0 -right-px z-20 hidden w-28 lg:block"
      aria-hidden="true"
    >
      <div className="absolute top-[6%] right-0 h-20 w-14 bg-white" />
      <div className="absolute top-[22%] right-0 h-12 w-9 bg-white" />
      <div className="absolute top-[36%] right-0 h-24 w-16 bg-white" />
      <div className="absolute top-[54%] right-0 h-14 w-11 bg-white" />
      <div className="absolute top-[68%] right-0 h-28 w-20 bg-white" />
      <div className="absolute top-[84%] right-0 h-16 w-12 bg-white" />
    </div>
  );
}
