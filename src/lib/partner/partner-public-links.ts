import { ROUTES } from "@/lib/constants";
import type { PartnerLinkType } from "@/lib/partner/partner-types";
import { getSiteUrl } from "@/lib/stripe";

export const PUBLIC_OFFER_SEGMENTS = {
  "creator-system": "product_purchase",
  travel: "travel_inquiry",
  business: "business_opportunity",
} as const;

export type PublicOfferSegment = keyof typeof PUBLIC_OFFER_SEGMENTS;

export function isPublicOfferSegment(value: string): value is PublicOfferSegment {
  return value in PUBLIC_OFFER_SEGMENTS;
}

export function offerSegmentForLinkType(linkType: PartnerLinkType): PublicOfferSegment | null {
  const match = Object.entries(PUBLIC_OFFER_SEGMENTS).find(([, type]) => type === linkType);
  return (match?.[0] as PublicOfferSegment | undefined) ?? null;
}

export type PartnerLinkOrigin = {
  origin: string;
  kind: "local" | "preview" | "production";
  label: string;
};

/** Uses the configured site origin. Local and preview hosts are never labeled as production. */
export function getPartnerLinkOrigin(): PartnerLinkOrigin {
  const origin = getSiteUrl();
  let host = origin;
  try {
    host = new URL(origin).host;
  } catch {
    host = origin;
  }
  if (host.startsWith("localhost") || host.startsWith("127.0.0.1")) {
    return { origin, kind: "local", label: "Local testing link" };
  }
  if (process.env.VERCEL_ENV === "preview" || host.endsWith(".vercel.app")) {
    return { origin, kind: "preview", label: "Preview link" };
  }
  return { origin, kind: "production", label: "Production link" };
}

export function usernameOfferPath(username: string, segment: PublicOfferSegment): string {
  return `${ROUTES.partnersR}/${username}/${segment}`;
}

export function usernameJoinPath(username: string): string {
  return `/join/${username}`;
}

export const OFFER_SEGMENT_COPY: Record<
  PublicOfferSegment,
  { title: string; explanation: string }
> = {
  "creator-system": {
    title: "Creator Development System",
    explanation:
      "Opens the 40-Day Creator Development Plan. A visit is recorded for you. A later purchase can be attributed only if this partner is eligible to share links.",
  },
  travel: {
    title: "Travel introduction",
    explanation:
      "Opens the traveler intake. Ivara Hous handles the booking conversation. Travel commissions are not automatic.",
  },
  business: {
    title: "Hospitality opportunity",
    explanation:
      "Opens the prospect form. Ivara Hous qualifies the lead, chooses creators, and controls the proposal. This is not a customer purchase link.",
  },
};
