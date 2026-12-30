type PartnerMoneyProps = {
  /** Integer minor units (cents). */
  cents: number;
  currency?: string;
  className?: string;
};

export function formatPartnerCents(cents: number, currency = "usd"): string {
  const safeCents = Number.isFinite(cents) ? Math.trunc(cents) : 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(safeCents / 100);
  } catch {
    return `$${(safeCents / 100).toFixed(2)}`;
  }
}

export function PartnerMoney({ cents, currency = "usd", className = "" }: PartnerMoneyProps) {
  return <span className={`tabular-nums ${className}`}>{formatPartnerCents(cents, currency)}</span>;
}
