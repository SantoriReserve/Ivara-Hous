export default function PartnerDashboardLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading partner workspace</p>
      <div className="h-8 w-40 animate-pulse bg-black/10" />
      <div className="h-12 w-2/3 animate-pulse bg-black/10" />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="h-40 animate-pulse bg-black/5" />
        <div className="h-40 animate-pulse bg-black/5" />
      </div>
    </div>
  );
}
