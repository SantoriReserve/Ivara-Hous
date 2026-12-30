import { NextResponse, type NextRequest } from "next/server";
import {
  ATTR_COOKIE,
  applyReferralClick,
  getAttributionCookieOptions,
  parseAttributionCookie,
  readCookieFromHeader,
} from "@/lib/partner/attribution";
import { ROUTES } from "@/lib/constants";

export const dynamic = "force-dynamic";

const PARTNER_CODE_REGEX = /^IH[A-Z0-9]{8}$/;
const LINK_CODE_REGEX = /^L[A-Z0-9]{12}$/;
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

/** Offers whose links should land on an Ivara intake form instead of a stored path. */
const OFFER_INTAKE_PATHS: Record<string, string> = {
  "luxury-travel-introduction": ROUTES.partnersIntroTravel,
  "hospitality-campaign-development": ROUTES.partnersIntroOpportunity,
};

function isSafeInternalPath(path: string | null | undefined): path is string {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    !/[\u0000-\u001f]/.test(path)
  );
}

function withPrivacyHeaders(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

function redirectTo(request: NextRequest, path: string): NextResponse {
  const url = new URL(path, request.url);
  const host = request.headers.get("host");
  if (host && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) url.host = host;
  return withPrivacyHeaders(NextResponse.redirect(url, 302));
}

/**
 * Referral entry point: /r/<link or partner code>.
 * Records a server-side click, sets a first-party httpOnly attribution cookie, and redirects.
 * Unknown, inactive, or ineligible codes redirect to the home page without saying why.
 * No IP address or user agent is stored.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code: rawCode } = await params;
  const code = decodeURIComponent(rawCode).trim().toUpperCase();

  const isLinkCode = LINK_CODE_REGEX.test(code);
  const isPartnerCode = PARTNER_CODE_REGEX.test(code);
  if (!isLinkCode && !isPartnerCode) {
    return redirectTo(request, ROUTES.home);
  }

  const existing = parseAttributionCookie(
    readCookieFromHeader(request.headers.get("cookie"), ATTR_COOKIE)
  );

  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const value = request.nextUrl.searchParams.get(key)?.trim();
    if (value) utm[key] = value.slice(0, 100);
  }

  try {
    const result = await applyReferralClick({
      linkCode: isLinkCode ? code : null,
      partnerCode: isPartnerCode ? code : null,
      visitorKey: existing?.visitorKey ?? null,
      path: `${ROUTES.partnersR}/${code}`,
      utm,
    });

    if (!result.ok) {
      return redirectTo(request, ROUTES.home);
    }

    const destination =
      (result.offerSlug && OFFER_INTAKE_PATHS[result.offerSlug]) ||
      (isSafeInternalPath(result.destinationPath) ? result.destinationPath : null) ||
      ROUTES.creatorDevelopmentPlan;

    const response = redirectTo(request, destination);
    response.cookies.set(
      result.cookie.name,
      result.cookie.value,
      getAttributionCookieOptions(result.cookie.maxAgeSeconds)
    );
    return response;
  } catch (error) {
    console.error("[referral] Click handling failed:", error);
    return redirectTo(request, ROUTES.home);
  }
}
