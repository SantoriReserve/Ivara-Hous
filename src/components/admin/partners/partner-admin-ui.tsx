/** Shared presentational helpers for the admin Partner Platform pages (server + client safe). */

export const compactInputClass =
  "border border-black/20 bg-white px-2 py-1.5 font-sans text-xs text-black placeholder:text-gray-muted focus:border-black focus:outline-none disabled:opacity-60";

export const filterInputClass =
  "border border-black/15 bg-white px-3 py-2 font-sans text-sm text-black placeholder:text-gray-muted focus:border-black focus:outline-none";

export const buttonClass = {
  primary:
    "border border-black bg-black px-3 py-1.5 font-sans text-[11px] uppercase tracking-nav text-white transition-colors hover:bg-white hover:text-black disabled:opacity-50",
  secondary:
    "border border-black/20 px-3 py-1.5 font-sans text-[11px] uppercase tracking-nav text-gray-mid transition-colors hover:border-black hover:text-black disabled:opacity-50",
  danger:
    "border border-red-700 px-3 py-1.5 font-sans text-[11px] uppercase tracking-nav text-red-700 transition-colors hover:bg-red-700 hover:text-white disabled:opacity-50",
} as const;

export type PillTone = "neutral" | "good" | "warn" | "bad" | "info";

const PILL_TONES: Record<PillTone, string> = {
  neutral: "border-black/15 text-gray-mid",
  good: "border-emerald-700/40 bg-emerald-50 text-emerald-800",
  warn: "border-amber-600/40 bg-amber-50 text-amber-800",
  bad: "border-red-700/40 bg-red-50 text-red-800",
  info: "border-sky-700/30 bg-sky-50 text-sky-800",
};

export function StatusPill({ label, tone = "neutral" }: { label: string; tone?: PillTone }) {
  return (
    <span
      className={`inline-block whitespace-nowrap border px-2 py-0.5 font-sans text-[10px] uppercase tracking-nav ${PILL_TONES[tone]}`}
    >
      {label.replace(/_/g, " ")}
    </span>
  );
}

export function toneForPartnerStatus(status: string): PillTone {
  switch (status) {
    case "qualified":
    case "payout_ready":
      return "good";
    case "dormant":
    case "onboarding":
    case "registered":
      return "warn";
    case "restricted":
    case "closed":
      return "bad";
    default:
      return "neutral";
  }
}

export function toneForCommissionStatus(status: string): PillTone {
  switch (status) {
    case "approved":
    case "payable":
    case "paid":
      return "good";
    case "held":
    case "disputed":
      return "warn";
    case "reversed":
      return "bad";
    case "payout_initiated":
      return "info";
    default:
      return "neutral";
  }
}

export function toneForSeverity(severity: string): PillTone {
  if (severity === "critical" || severity === "high") return "bad";
  if (severity === "medium") return "warn";
  return "neutral";
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

/** Cents -> dollar string for form inputs (empty when unset). */
export function centsToInput(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? "" : (cents / 100).toFixed(2);
}
