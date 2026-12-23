import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthEmailLinkHandler } from "@/components/auth/AuthEmailLinkHandler";
import { AuthLinkErrorAlert } from "@/components/auth/AuthLinkErrorAlert";
import { PartnerLoginForm } from "@/components/partners/PartnerLoginForm";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { getCurrentUser } from "@/lib/auth/require-user";
import { ROUTES } from "@/lib/constants";
import { isPartnerPlatformEnabled } from "@/lib/partner/partner-config";
import { getPartnerByUserId } from "@/lib/partner/partner-repository";
import { getSafePartnerNext, isOnboardingComplete } from "@/lib/partner/partner-session";

export const metadata: Metadata = {
  title: "Sign In",
  robots: { index: false, follow: false },
};

type PartnerLoginPageProps = {
  searchParams: Promise<{ next?: string; error?: string }>;
};

export default async function PartnerLoginPage({ searchParams }: PartnerLoginPageProps) {
  if (!isPartnerPlatformEnabled()) {
    redirect(ROUTES.home);
  }

  const { next, error } = await searchParams;
  const safeNext = getSafePartnerNext(next) ?? undefined;

  const user = await getCurrentUser().catch(() => null);
  if (user && !user.emailConfirmed) {
    redirect(ROUTES.partnersVerifyEmail);
  }
  if (user) {
    const partner = await getPartnerByUserId(user.id).catch(() => null);
    if (!partner) redirect(ROUTES.partnersRegister);
    redirect(
      isOnboardingComplete(partner)
        ? (safeNext ?? ROUTES.partnersDashboard)
        : ROUTES.partnersOnboarding
    );
  }

  return (
    <section className="py-section sm:py-section-md lg:py-section-lg">
      <div className="luxury-container">
        <div className="mx-auto max-w-md">
          <p className="luxury-label mb-4 text-center !text-gray-mid">Partner Platform</p>
          <h1 className="text-center font-serif text-3xl font-normal tracking-tight text-black sm:text-4xl">
            Sign In
          </h1>
          <p className="mt-4 text-center font-sans text-sm leading-relaxed text-gray-mid">
            Use the email and password for your partner account.
          </p>

          <AuthEmailLinkHandler mode="silent" />
          <AuthLinkErrorAlert error={error} forPartner />

          <div className="mt-10">
            <PartnerLoginForm next={safeNext} />
          </div>

          <p className="mt-10 text-center font-sans text-sm text-gray-mid">
            Need a partner account?{" "}
            <Link href={ROUTES.partnersRegister} className={PARTNER_LINK_CLASS}>
              Create your partner account
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
