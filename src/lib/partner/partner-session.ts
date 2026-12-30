import { cache } from "react";
import { requirePartnerRecord, type PartnerSession } from "@/lib/partner/partner-auth";
import type { PartnerRecord } from "@/lib/partner/partner-types";

/** Request-scoped memo so layout + page share one partner lookup. */
export const getPartnerSession: () => Promise<PartnerSession> = cache(requirePartnerRecord);

export const PARTNER_ONBOARDING_STEP_COUNT = 11;

export function isOnboardingComplete(partner: PartnerRecord): boolean {
  return Boolean(partner.salesEligible || partner.onboardingState?.completedAt);
}

export function isPartnerRestricted(partner: PartnerRecord): boolean {
  return partner.accountStatus === "restricted" || partner.accountStatus === "closed";
}

export function getSafePartnerNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/partners/") || next.startsWith("//") || next.includes("\\")) {
    return null;
  }
  return next;
}
