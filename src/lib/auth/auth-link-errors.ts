import { ROUTES } from "@/lib/constants";

/** Stable error codes shown in the UI. Never include tokens or raw provider payloads. */
export const AUTH_LINK_ERROR = {
  expired: "auth_link_expired",
  invalid: "auth_link_invalid",
  used: "auth_link_used",
  failed: "auth_callback_failed",
} as const;

export type AuthLinkErrorCode = (typeof AUTH_LINK_ERROR)[keyof typeof AUTH_LINK_ERROR];

export function isAuthLinkErrorCode(value: string | null | undefined): value is AuthLinkErrorCode {
  return Boolean(value && Object.values(AUTH_LINK_ERROR).includes(value as AuthLinkErrorCode));
}

/** Map Supabase hash/query error codes to safe UI codes without exposing details. */
export function mapAuthProviderError(params: {
  error?: string | null;
  errorCode?: string | null;
  errorDescription?: string | null;
}): AuthLinkErrorCode {
  const blob = [params.error, params.errorCode, params.errorDescription]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (!blob) return AUTH_LINK_ERROR.failed;

  if (/expired|otp_expired|flow_state_expired/.test(blob)) {
    return AUTH_LINK_ERROR.expired;
  }
  if (/already|used|replay|flow_state_not_found/.test(blob)) {
    return AUTH_LINK_ERROR.used;
  }
  if (/invalid|malformed|not.?found|bad.?jwt|token/.test(blob)) {
    return AUTH_LINK_ERROR.invalid;
  }
  return AUTH_LINK_ERROR.failed;
}

export function authLinkRecoveryCopy(error: AuthLinkErrorCode, forPartner: boolean): {
  title: string;
  body: string;
  primaryHref: string;
  primaryLabel: string;
} {
  if (forPartner) {
    if (error === AUTH_LINK_ERROR.expired) {
      return {
        title: "Verification link expired",
        body: "That email link has expired. Sign in with the password you created during registration, or use Forgot password if you need a new access link.",
        primaryHref: ROUTES.partnersLogin,
        primaryLabel: "Sign in to Partner Platform",
      };
    }
    if (error === AUTH_LINK_ERROR.used) {
      return {
        title: "Link already used",
        body: "This verification link was already used. Sign in with your email and password to continue onboarding.",
        primaryHref: ROUTES.partnersLogin,
        primaryLabel: "Sign in to Partner Platform",
      };
    }
    if (error === AUTH_LINK_ERROR.invalid) {
      return {
        title: "Verification link invalid",
        body: "That email link is not valid. Sign in with your password, or request a new password reset link if you cannot access the account.",
        primaryHref: ROUTES.partnersLogin,
        primaryLabel: "Sign in to Partner Platform",
      };
    }
    return {
      title: "Could not finish verification",
      body: "We could not complete that email link. Sign in with your email and password, or use Forgot password for a new link.",
      primaryHref: ROUTES.partnersLogin,
      primaryLabel: "Sign in to Partner Platform",
    };
  }

  if (error === AUTH_LINK_ERROR.expired) {
    return {
      title: "Link expired",
      body: "That email link has expired. Request a new password reset or sign-in link to continue.",
      primaryHref: ROUTES.loginForgotPassword,
      primaryLabel: "Request a new link",
    };
  }
  if (error === AUTH_LINK_ERROR.used) {
    return {
      title: "Link already used",
      body: "This email link was already used. Sign in with your password, or request a new reset link if needed.",
      primaryHref: ROUTES.login,
      primaryLabel: "Back to Sign In",
    };
  }
  if (error === AUTH_LINK_ERROR.invalid) {
    return {
      title: "Link invalid",
      body: "That email link is not valid. Request a new password reset link to continue.",
      primaryHref: ROUTES.loginForgotPassword,
      primaryLabel: "Request a new link",
    };
  }
  return {
    title: "Could not finish sign-in",
    body: "Sign-in could not be completed from that email link. Use your email and password, or request a new password reset link.",
    primaryHref: ROUTES.login,
    primaryLabel: "Back to Sign In",
  };
}

export function resolveAuthFailurePath(next: string | null | undefined, error: AuthLinkErrorCode): string {
  const partnerNext =
    Boolean(next?.startsWith("/partners/")) || next === ROUTES.partnersLogin || next === ROUTES.partnersRegister;
  const base = partnerNext ? ROUTES.partnersLogin : ROUTES.login;
  const params = new URLSearchParams();
  params.set("error", error);
  if (next?.startsWith("/") && !next.startsWith("//")) {
    params.set("next", next);
  }
  return `${base}?${params.toString()}`;
}
