"use client";

import { useEffect, useState } from "react";
import {
  AUTH_LINK_ERROR,
  mapAuthProviderError,
  resolveAuthFailurePath,
} from "@/lib/auth/auth-link-errors";
import { ROUTES } from "@/lib/constants";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

function readHashParams(): URLSearchParams {
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return new URLSearchParams();
  return new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
}

function hasUsableAuthHash(hashParams: URLSearchParams): boolean {
  return Boolean(
    hashParams.get("access_token") ||
      hashParams.get("error") ||
      hashParams.get("error_code") ||
      hashParams.get("type")
  );
}

function safeNextFromSearch(): string | null {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) {
    return null;
  }
  return next;
}

function isPartnerDestination(next: string | null): boolean {
  return Boolean(next?.startsWith("/partners/"));
}

/**
 * Completes Supabase email links that deliver tokens in the URL hash.
 * The server never sees the fragment, so this runs in the browser, then
 * re-enters /auth/callback with cookies established (no tokens in query).
 * Never logs token values.
 */
export function AuthEmailLinkHandler({
  mode = "page",
}: {
  /** "page" shows a short verifying state; "silent" runs in the background on login screens. */
  mode?: "page" | "silent";
}) {
  const [status, setStatus] = useState<"idle" | "working" | "done">("idle");

  useEffect(() => {
    const hashParams = readHashParams();
    if (!hasUsableAuthHash(hashParams)) {
      setStatus("done");
      return;
    }

    let cancelled = false;
    setStatus("working");

    void (async () => {
      const next = safeNextFromSearch();
      const providerError = hashParams.get("error");
      const providerCode = hashParams.get("error_code");
      const providerDescription = hashParams.get("error_description");

      if (providerError || providerCode) {
        const code = mapAuthProviderError({
          error: providerError,
          errorCode: providerCode,
          errorDescription: providerDescription,
        });
        // Drop the hash before navigating so tokens never linger in history.
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        window.location.replace(resolveAuthFailurePath(next, code));
        return;
      }

      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      const hashType = hashParams.get("type");

      if (hashType === "recovery") {
        window.location.replace(`${ROUTES.loginResetPassword}${window.location.hash}`);
        return;
      }

      if (!accessToken || !refreshToken) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        window.location.replace(resolveAuthFailurePath(next, AUTH_LINK_ERROR.invalid));
        return;
      }

      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });

        if (cancelled) return;

        if (error || !data.session) {
          console.error("[auth] email link session establish failed");
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
          const code = mapAuthProviderError({
            error: error?.name,
            errorCode: error?.code,
            errorDescription: error?.message,
          });
          window.location.replace(resolveAuthFailurePath(next, code));
          return;
        }

        const continueUrl = new URL(ROUTES.authCallback, window.location.origin);
        continueUrl.searchParams.set("established", "1");
        // Preserve an explicit next when present. Otherwise the server resolves
        // partner → onboarding and everyone else → dashboard.
        if (next) {
          continueUrl.searchParams.set("next", next);
        } else if (isPartnerDestination(window.location.pathname) || hashType === "signup") {
          continueUrl.searchParams.set("next", `${ROUTES.partnersOnboarding}?welcome=1`);
        }
        // Clear tokens from the address bar before the next navigation.
        window.history.replaceState(null, "", window.location.pathname);
        window.location.replace(continueUrl.toString());
      } catch {
        if (cancelled) return;
        console.error("[auth] email link handler failed");
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        window.location.replace(resolveAuthFailurePath(next, AUTH_LINK_ERROR.failed));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (mode === "silent" || status !== "working") {
    return null;
  }

  return (
    <p className="font-sans text-sm text-gray-mid" role="status">
      Confirming your email link…
    </p>
  );
}
