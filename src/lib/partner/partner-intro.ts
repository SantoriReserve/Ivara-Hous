import { cookies } from "next/headers";
import { ATTR_COOKIE, parseAttributionCookie } from "@/lib/partner/attribution";
import { getPartnerByReferralCode, listPartnerLinks } from "@/lib/partner/partner-repository";
import type { PartnerLinkType } from "@/lib/partner/partner-types";

export type IntroAttribution = {
  partnerId: string;
  linkId: string | null;
};

/**
 * Resolves the partner behind an attributed intake form from the server-set referral
 * cookie. Returns null when there is no valid, eligible attribution; callers must not reveal
 * partner identity to the visitor.
 */
export async function resolveIntroAttribution(
  linkType: Extract<PartnerLinkType, "travel_inquiry" | "business_opportunity">
): Promise<IntroAttribution | null> {
  const jar = await cookies();
  const parsed = parseAttributionCookie(jar.get(ATTR_COOKIE)?.value);
  if (!parsed) {
    return null;
  }

  const partner = await getPartnerByReferralCode(parsed.partnerCode);
  if (
    !partner ||
    !partner.salesEligible ||
    partner.accountStatus === "restricted" ||
    partner.accountStatus === "closed"
  ) {
    return null;
  }

  const links = await listPartnerLinks(partner.id);
  const link = links.find((candidate) => candidate.linkType === linkType && candidate.isActive);

  return { partnerId: partner.id, linkId: link?.id ?? null };
}
