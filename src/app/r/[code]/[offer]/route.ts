import { NextResponse, type NextRequest } from "next/server";
import {
  ATTR_COOKIE,
  applyReferralClick,
  getAttributionCookieOptions,
  parseAttributionCookie,
  readCookieFromHeader,
} from "@/lib/partner/attribution";
import {
  PUBLIC_OFFER_SEGMENTS,
  isPublicOfferSegment,
  usernameOfferPath,
} from "@/lib/partner/partner-public-links";
import { findUsernameOwner, getPartnerById, listPartnerLinks } from "@/lib/partner/partner-repository";
import { ROUTES } from "@/lib/constants";

export const dynamic = "force-dynamic";

const OFFER_INTAKE_PATHS: Record<string, string> = {
  "luxury-travel-introduction": ROUTES.partnersIntroTravel,
  "hospitality-campaign-development": ROUTES.partnersIntroOpportunity,
};

function redirectTo(request: NextRequest, path: string, status = 302) {
  const url = new URL(path, request.url);
  const host = request.headers.get("host");
  if (host && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) url.host = host;
  const response = NextResponse.redirect(url, status);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/**
 * Username offer links: /r/<username>/<creator-system|travel|business>.
 * Records attribution for the same partner even when the username has been retired.
 * Does not grant partner access and does not publish personal details.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string; offer: string }> }
) {
  const { code, offer } = await params;
  const username = decodeURIComponent(code).trim().toLowerCase();
  const segment = decodeURIComponent(offer).trim().toLowerCase();
  if (!isPublicOfferSegment(segment)) {
    return redirectTo(request, ROUTES.home);
  }

  try {
    const owner = await findUsernameOwner(username);
    if (!owner) return redirectTo(request, ROUTES.home);
    const partner = await getPartnerById(owner.partnerId);
    if (
      !partner ||
      !partner.salesEligible ||
      partner.accountStatus === "restricted" ||
      partner.accountStatus === "closed"
    ) {
      return redirectTo(request, ROUTES.home);
    }

    if (owner.retired && owner.username && owner.username !== username) {
      return redirectTo(request, usernameOfferPath(owner.username, segment));
    }

    const linkType = PUBLIC_OFFER_SEGMENTS[segment];
    const links = await listPartnerLinks(partner.id);
    const link = links.find((candidate) => candidate.linkType === linkType && candidate.isActive);
    if (!link) return redirectTo(request, ROUTES.home);

    const existing = parseAttributionCookie(
      readCookieFromHeader(request.headers.get("cookie"), ATTR_COOKIE)
    );
    const result = await applyReferralClick({
      linkCode: link.code,
      visitorKey: existing?.visitorKey ?? null,
      path: usernameOfferPath(username, segment),
    });
    if (!result.ok) return redirectTo(request, ROUTES.home);

    const destination =
      (result.offerSlug && OFFER_INTAKE_PATHS[result.offerSlug]) ||
      link.destinationPath ||
      ROUTES.creatorDevelopmentPlan;

    const response = redirectTo(request, destination);
    response.cookies.set(
      result.cookie.name,
      result.cookie.value,
      getAttributionCookieOptions(result.cookie.maxAgeSeconds)
    );
    return response;
  } catch (error) {
    console.error("[referral] Username link failed:", error);
    return redirectTo(request, ROUTES.home);
  }
}
