import { type NextRequest, NextResponse } from "next/server";
import { ADMIN_PIN_COOKIE, verifyPinSessionToken } from "@/lib/admin/admin-pin-auth";
import { ROUTES } from "@/lib/constants";
import { isPartnerPublicPageEnabled } from "@/lib/partner/partner-config";
import { updateSupabaseSession } from "@/lib/supabase/middleware";

function isAdminPath(pathname: string): boolean {
  return pathname === ROUTES.admin || pathname.startsWith(`${ROUTES.admin}/`);
}

function isAdminPublicPath(pathname: string): boolean {
  return (
    pathname === ROUTES.adminGate ||
    pathname === ROUTES.adminAccessDenied ||
    pathname === "/api/admin/pin"
  );
}

function hasAuthCallbackParams(request: NextRequest): boolean {
  const { searchParams } = request.nextUrl;
  return (
    searchParams.has("code") ||
    (searchParams.has("token_hash") && searchParams.has("type"))
  );
}

function isRecentRecoverySentAt(recoverySentAt: string | undefined): boolean {
  if (!recoverySentAt) {
    return false;
  }

  const sentAt = Date.parse(recoverySentAt);
  return !Number.isNaN(sentAt) && Date.now() - sentAt < 60 * 60 * 1000;
}

function redirectToLogin(request: NextRequest, pathname: string): NextResponse {
  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = ROUTES.login;
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

function isPartnerPath(pathname: string): boolean {
  return pathname === ROUTES.partners || pathname.startsWith(`${ROUTES.partners}/`);
}

function isPartnerPublicPath(pathname: string): boolean {
  return [
    ROUTES.partnersLogin,
    ROUTES.partnersRegister,
    ROUTES.partnersVerifyEmail,
    // Attributed intake forms are completed by travelers/prospects who have no partner account.
    ROUTES.partnersIntroTravel,
    ROUTES.partnersIntroOpportunity,
    ROUTES.partnersProgram,
  ].some(
    (publicPath) => pathname === publicPath || pathname.startsWith(`${publicPath}/`)
  );
}

/** `/partners` child routes require auth; login, register, attributed intro forms, and `/r/*` referral redirects stay public. */
function isPartnerAuthRequired(pathname: string): boolean {
  return pathname.startsWith(`${ROUTES.partners}/`) && !isPartnerPublicPath(pathname);
}

function withPartnerNoIndex(response: NextResponse, pathname: string): NextResponse {
  const programPath =
    pathname === ROUTES.partnersProgram || pathname.startsWith(`${ROUTES.partnersProgram}/`);
  if (programPath && isPartnerPublicPageEnabled()) {
    return response;
  }
  if (isPartnerPath(pathname)) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

function redirectToPartnerLogin(request: NextRequest, pathname: string): NextResponse {
  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = ROUTES.partnersLogin;
  loginUrl.search = "";
  loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
  return withPartnerNoIndex(NextResponse.redirect(loginUrl), pathname);
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  try {
    if (hasAuthCallbackParams(request) && pathname !== ROUTES.authCallback) {
      const callbackUrl = request.nextUrl.clone();
      if (!callbackUrl.searchParams.has("next")) {
        const isRecovery =
          callbackUrl.searchParams.get("type") === "recovery" ||
          pathname === ROUTES.loginResetPassword ||
          pathname === ROUTES.home;
        if (isRecovery) {
          callbackUrl.searchParams.set("next", ROUTES.loginResetPassword);
        }
      }
      callbackUrl.pathname = ROUTES.authCallback;
      return NextResponse.redirect(callbackUrl);
    }

    const { supabase, supabaseResponse } = await updateSupabaseSession(request);

    if (pathname === ROUTES.home && supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (isRecentRecoverySentAt(user?.recovery_sent_at)) {
        const resetUrl = request.nextUrl.clone();
        resetUrl.pathname = ROUTES.loginResetPassword;
        resetUrl.search = "";
        return NextResponse.redirect(resetUrl);
      }
    }

    const requiresDashboardAuth =
      pathname === ROUTES.dashboard || pathname.startsWith(`${ROUTES.dashboard}/`);
    const requiresAdminAuth = isAdminPath(pathname) && !isAdminPublicPath(pathname);

    if (requiresDashboardAuth) {
      if (!supabase) {
        return redirectToLogin(request, pathname);
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        return redirectToLogin(request, pathname);
      }
    }

    if (isPartnerAuthRequired(pathname)) {
      if (!supabase) {
        return redirectToPartnerLogin(request, pathname);
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        return redirectToPartnerLogin(request, pathname);
      }
    }

    if (requiresAdminAuth) {
      const pinToken = request.cookies.get(ADMIN_PIN_COOKIE)?.value;
      let hasPinAccess = false;

      if (pinToken) {
        try {
          hasPinAccess = await verifyPinSessionToken(pinToken);
        } catch (error) {
          console.error("[middleware] Admin PIN verification failed:", error);
        }
      }

      if (!hasPinAccess && supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          const gateUrl = request.nextUrl.clone();
          gateUrl.pathname = ROUTES.adminGate;
          // Drop the original query (e.g. includeTestData) from the gate URL itself;
          // preserve it only inside `next` so the PIN form returns to the full target.
          gateUrl.search = "";
          gateUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
          return NextResponse.redirect(gateUrl);
        }
      } else if (!hasPinAccess) {
        const gateUrl = request.nextUrl.clone();
        gateUrl.pathname = ROUTES.adminGate;
        gateUrl.search = "";
        gateUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
        return NextResponse.redirect(gateUrl);
      }
    }

    return withPartnerNoIndex(supabaseResponse, pathname);
  } catch (error) {
    console.error("[middleware] Unhandled error:", error);
    return withPartnerNoIndex(NextResponse.next(), pathname);
  }
}

export const config = {
  matcher: [
    /*
     * Run on pages only — skip static assets and API routes (checkout, webhooks, etc.)
     * so Edge middleware cannot block Stripe or other server handlers.
     */
    "/((?!_next/static|_next/image|favicon.ico|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
