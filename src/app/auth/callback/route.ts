import { type EmailOtpType } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import {
  claimPurchaseByCheckoutSessionId,
  claimUnclaimedPurchasesForEmail,
} from "@/lib/auth/claim-purchase";
import {
  AUTH_LINK_ERROR,
  mapAuthProviderError,
  resolveAuthFailurePath,
} from "@/lib/auth/auth-link-errors";
import { ROUTES } from "@/lib/constants";
import { sendPartnerWelcomeEmail } from "@/lib/partner/partner-registration";
import { getPartnerByUserId, recordPartnerSignIn } from "@/lib/partner/partner-repository";
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/server";

function resolveSafeRedirectPath(next: string | null, isRecovery: boolean): string {
  if (isRecovery) {
    return ROUTES.loginResetPassword;
  }

  if (next?.startsWith("/")) {
    return next;
  }

  return ROUTES.dashboard;
}

function isRecoveryFlow(params: {
  type: EmailOtpType | null;
  next: string | null;
  recoverySentAt: string | undefined;
}): boolean {
  if (params.type === "recovery") {
    return true;
  }

  if (params.next === ROUTES.loginResetPassword) {
    return true;
  }

  if (params.recoverySentAt) {
    const sentAt = Date.parse(params.recoverySentAt);
    if (!Number.isNaN(sentAt) && Date.now() - sentAt < 60 * 60 * 1000) {
      return true;
    }
  }

  return false;
}

function redirectWithAuthCookies(
  origin: string,
  path: string,
  authResponse: NextResponse
): NextResponse {
  const redirectResponse = NextResponse.redirect(`${origin}${path}`);
  authResponse.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie);
  });
  return redirectResponse;
}

/** Recovery links that need the reset-password page with the hash intact. */
function recoveryHashHandoffResponse(targetPath: string): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Redirecting…</title></head>
<body>
<script>
window.location.replace(${JSON.stringify(targetPath)} + (window.location.hash || ""));
</script>
</body>
</html>`;

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

/**
 * Email confirmation / magic links often arrive with tokens only in the URL hash.
 * The server cannot read the fragment, so we hand off to a tiny client page that
 * establishes the session, then re-enters this route with cookies (no tokens in query).
 */
function emailLinkHashHandoffResponse(next: string | null): NextResponse {
  const failurePath = resolveAuthFailurePath(next, AUTH_LINK_ERROR.invalid);
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex, nofollow">
  <title>Confirming email…</title>
  <style>
    body { font-family: system-ui, sans-serif; color: #111; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #f7f5f2; }
    p { font-size: 14px; color: #666; }
  </style>
</head>
<body>
  <p>Confirming your email link…</p>
  <script>
    (function () {
      var hash = window.location.hash || "";
      if (!hash || hash.length < 2) {
        window.location.replace(${JSON.stringify(failurePath)});
        return;
      }
      // Keep next in the query; complete uses the browser Supabase client (hash is never sent to the server).
      var target = ${JSON.stringify(ROUTES.authCallback + "/complete")};
      var params = new URLSearchParams(window.location.search);
      window.location.replace(target + (params.toString() ? "?" + params.toString() : "") + hash);
    })();
  </script>
</body>
</html>`;

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function failureRedirect(origin: string, next: string | null, error: string): NextResponse {
  const code = mapAuthProviderError({ error });
  const path = resolveAuthFailurePath(next, code);
  return NextResponse.redirect(`${origin}${path}`);
}

async function finalizeAuthenticatedSession(params: {
  origin: string;
  next: string | null;
  type: EmailOtpType | null;
  sessionId: string | null;
  authResponse: NextResponse;
}): Promise<NextResponse> {
  const { origin, next, type, sessionId, authResponse } = params;
  const supabase = await createSupabaseRouteHandlerClient(authResponse);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return failureRedirect(origin, next, "session_missing");
  }

  const isRecovery = isRecoveryFlow({
    type,
    next,
    recoverySentAt: user.recovery_sent_at,
  });

  if (isRecovery) {
    return redirectWithAuthCookies(origin, ROUTES.loginResetPassword, authResponse);
  }

  let claimWarning: string | null = null;

  if (user.email) {
    try {
      if (sessionId) {
        const result = await claimPurchaseByCheckoutSessionId(user.id, user.email, sessionId);
        if (!result.claimed) {
          claimWarning = result.reason ?? "claim_failed";
        }
      } else {
        await claimUnclaimedPurchasesForEmail(user.id, user.email);
      }
    } catch (claimError) {
      console.error("[auth/callback] Purchase claim failed");
      claimWarning = "claim_failed";
    }
  }

  if (claimWarning) {
    return redirectWithAuthCookies(
      origin,
      `${ROUTES.accessDenied}?reason=${encodeURIComponent(claimWarning)}`,
      authResponse
    );
  }

  let destination = resolveSafeRedirectPath(next, false);
  if (user.id && user.email) {
    try {
      const partner = await getPartnerByUserId(user.id);
      if (partner) {
        await recordPartnerSignIn(partner.id).catch(() => partner);
        const wantsPartnerWelcome =
          Boolean(next?.startsWith(ROUTES.partnersOnboarding)) ||
          Boolean(next?.startsWith(ROUTES.partnersDashboard)) ||
          Boolean(next?.includes("welcome=1")) ||
          !next ||
          next === ROUTES.dashboard;
        if (wantsPartnerWelcome) {
          await sendPartnerWelcomeEmail({
            partnerId: partner.id,
            email: user.email,
            fullName: partner.fullName,
          });
        }
        if (!next || next === ROUTES.dashboard) {
          destination = ROUTES.partnersOnboarding;
        }
      }
    } catch {
      console.error("[auth/callback] partner post-auth failed");
    }
  }

  return redirectWithAuthCookies(origin, destination, authResponse);
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = searchParams.get("next");
  const sessionId = searchParams.get("session_id");
  const established = searchParams.get("established") === "1";

  // Client already established cookies from a hash link; finish partner welcome + redirect.
  if (established) {
    const authResponse = NextResponse.next();
    return finalizeAuthenticatedSession({
      origin,
      next,
      type,
      sessionId,
      authResponse,
    });
  }

  if (!code && !(tokenHash && type)) {
    if (next === ROUTES.loginResetPassword) {
      return recoveryHashHandoffResponse(`${origin}${ROUTES.loginResetPassword}`);
    }

    // Implicit/email links: tokens are in the hash. Hand off to the browser completer.
    return emailLinkHashHandoffResponse(next);
  }

  const authResponse = NextResponse.next();
  const supabase = await createSupabaseRouteHandlerClient(authResponse);

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });

    if (error) {
      console.error("[auth/callback] OTP verification failed");
      return failureRedirect(origin, next, error.code || error.message);
    }
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      console.error("[auth/callback] Session exchange failed");
      return failureRedirect(origin, next, error.code || error.message);
    }
  }

  return finalizeAuthenticatedSession({
    origin,
    next,
    type,
    sessionId,
    authResponse,
  });
}
