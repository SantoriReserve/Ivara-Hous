import type { Metadata } from "next";
import { AuthEmailLinkHandler } from "@/components/auth/AuthEmailLinkHandler";

export const metadata: Metadata = {
  title: "Confirming email",
  robots: { index: false, follow: false },
};

/**
 * Browser-only step for Supabase email links that deliver session tokens in the URL hash.
 * Completes setSession, then returns to /auth/callback?established=1 (cookies only; no tokens).
 */
export default function AuthCallbackCompletePage() {
  return (
    <main className="grid min-h-[50vh] place-items-center px-6">
      <AuthEmailLinkHandler mode="page" />
    </main>
  );
}
