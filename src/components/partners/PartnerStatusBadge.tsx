type Tone = "neutral" | "active" | "attention" | "muted";

const TONE_STYLES: Record<Tone, string> = {
  neutral: "border-black/20 text-gray-mid",
  active: "border-black text-black",
  attention: "border-black/60 text-black",
  muted: "border-black/10 text-gray-mid",
};

/** Marker glyph keeps meaning available without relying on color. */
const TONE_MARKER: Record<Tone, string> = {
  neutral: "○",
  active: "●",
  attention: "◐",
  muted: "–",
};

const STATUS_TONES: Record<string, Tone> = {
  // account
  registered: "neutral",
  onboarding: "neutral",
  qualified: "active",
  payout_ready: "active",
  dormant: "muted",
  restricted: "attention",
  closed: "muted",
  // commissions
  pending: "neutral",
  approved: "neutral",
  payable: "active",
  payout_initiated: "active",
  paid: "active",
  held: "attention",
  reversed: "muted",
  disputed: "attention",
  // opportunities / travel / tickets
  submitted: "neutral",
  duplicate_review: "attention",
  outreach: "neutral",
  interested: "neutral",
  proposal_internal: "neutral",
  proposal_sent: "neutral",
  agreement_signed: "active",
  client_paid: "active",
  creator_confirmed: "active",
  in_delivery: "active",
  completed: "active",
  commission_settled: "active",
  closed_lost: "muted",
  contacted: "neutral",
  quoted: "neutral",
  confirmed: "active",
  travelled: "active",
  cancelled: "muted",
  commission_received: "active",
  open: "neutral",
  resolved: "active",
  initiated: "active",
  failed: "attention",
  // attributions / links
  expired: "muted",
  superseded: "muted",
  invalidated: "muted",
  inactive: "muted",
  not_started: "neutral",
  verified: "active",
  unsupported: "muted",
};

const LABEL_OVERRIDES: Record<string, string> = {
  payout_ready: "Payout ready",
  payout_initiated: "Payout initiated",
  duplicate_review: "Under review",
  closed_lost: "Closed",
  not_started: "Not started",
  proposal_internal: "Proposal in preparation",
  proposal_sent: "Proposal sent",
};

export function humanizeStatus(status: string): string {
  if (LABEL_OVERRIDES[status]) return LABEL_OVERRIDES[status];
  const spaced = status.replace(/_/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

type PartnerStatusBadgeProps = {
  status: string;
  label?: string;
  tone?: Tone;
  className?: string;
};

export function PartnerStatusBadge({ status, label, tone, className = "" }: PartnerStatusBadgeProps) {
  const resolvedTone = tone ?? STATUS_TONES[status] ?? "neutral";

  return (
    <span
      className={`inline-flex items-center gap-2 border px-2.5 py-1 font-sans text-[11px] font-medium uppercase tracking-nav ${TONE_STYLES[resolvedTone]} ${className}`}
    >
      <span aria-hidden>{TONE_MARKER[resolvedTone]}</span>
      {label ?? humanizeStatus(status)}
    </span>
  );
}
