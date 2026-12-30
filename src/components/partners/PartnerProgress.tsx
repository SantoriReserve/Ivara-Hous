type PartnerProgressProps = {
  value: number;
  max: number;
  label: string;
  /** Visible caption, e.g. "Step 3 of 11". Defaults to value/max. */
  caption?: string;
};

export function PartnerProgress({ value, max, label, caption }: PartnerProgressProps) {
  const safeMax = Math.max(max, 1);
  const safeValue = Math.min(Math.max(value, 0), safeMax);
  const percent = Math.round((safeValue / safeMax) * 100);

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-4 font-sans text-xs uppercase tracking-nav text-gray-mid">
        <span>{label}</span>
        <span>{caption ?? `${safeValue} of ${safeMax}`}</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={safeValue}
        aria-label={label}
        aria-valuetext={caption ?? `${safeValue} of ${safeMax}`}
        className="h-px w-full bg-black/15"
      >
        <div className="h-[3px] -translate-y-px bg-black transition-all duration-luxury ease-luxury" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
