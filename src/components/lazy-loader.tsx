type LazyLoaderProps = {
  label?: string;
  rows?: number;
  cards?: number;
};

/** Lightweight fallback for route transitions and async content. */
export function LazyLoader({ label = 'Loading content', rows = 4, cards = 2 }: LazyLoaderProps) {
  const safeRows = Math.max(0, Math.min(8, rows));
  const safeCards = Math.max(0, Math.min(4, cards));
  return (
    <section aria-busy="true" aria-label={label} role="status" className="lazy-loader space-y-5">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="space-y-3">
        <div className="lazy-loader-shape h-8 w-52 rounded-lg" />
        <div className="lazy-loader-shape h-4 w-72 max-w-full rounded" />
      </div>
      {safeCards > 0 && <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: safeCards }, (_, index) => <div key={index} className="card p-5 space-y-4">
          <div className="lazy-loader-shape h-4 w-28 rounded" />
          <div className="lazy-loader-shape h-7 w-36 rounded" />
        </div>)}
      </div>}
      {safeRows > 0 && <div aria-hidden="true" className="card p-5 space-y-4">
        {Array.from({ length: safeRows }, (_, index) => <div key={index} className="lazy-loader-shape h-5 rounded" style={{ width: `${94 - index * 9}%` }} />)}
      </div>}
    </section>
  );
}
