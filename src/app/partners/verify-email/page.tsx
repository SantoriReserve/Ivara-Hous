import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { resendPartnerVerificationAction } from "@/app/actions/partner-actions";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { getCurrentUser } from "@/lib/auth/require-user";
import { ROUTES, SITE_NAME } from "@/lib/constants";
import { isPartnerPlatformEnabled } from "@/lib/partner/partner-config";
import { getPartnerByUserId } from "@/lib/partner/partner-repository";
import { isOnboardingComplete } from "@/lib/partner/partner-session";

export const metadata: Metadata = {
  title: { absolute: `Verify your email | ${SITE_NAME}` },
  robots: { index: false, follow: false },
};

type PageProps = {
  searchParams: Promise<{ sent?: string; error?: string }>;
};

export default async function PartnerVerifyEmailPage({ searchParams }: PageProps) {
  if (!isPartnerPlatformEnabled()) {
    redirect(ROUTES.home);
  }

  const { sent, error } = await searchParams;
  const user = await getCurrentUser().catch(() => null);
  if (user?.emailConfirmed) {
    const partner = await getPartnerByUserId(user.id).catch(() => null);
    if (!partner) redirect(ROUTES.partnersRegister);
    redirect(isOnboardingComplete(partner) ? ROUTES.partnersDashboard : ROUTES.partnersOnboarding);
  }

  return (
    <section className="py-section sm:py-section-md lg:py-section-lg">
      <div className="luxury-container">
        <div className="mx-auto max-w-lg">
          <p className="luxury-label mb-4 text-center !text-gray-mid">Ivara Partner Program</p>
          <h1 className="text-center font-serif text-3xl font-normal tracking-tight text-black sm:text-4xl">
            Verify your email
          </h1>
          <p className="mt-4 text-center font-sans text-sm leading-relaxed text-gray-mid">
            Open the confirmation link sent to your inbox. Partner onboarding and the dashboard stay
            closed until that email is verified. Passwords are never emailed.
          </p>
          {sent === "1" ? (
            <p className="mt-6 text-center font-sans text-sm text-black" role="status">
              A new verification email was sent if this address still needs confirmation.
            </p>
          ) : null}
          {error ? (
            <p className="mt-6 text-center font-sans text-sm text-red-700" role="alert">
              {error}
            </p>
          ) : null}
          {user?.email ? (
            <form action={resendPartnerVerificationAction} className="mt-10 text-center">
              <button
                type="submit"
                className="border border-black bg-black px-6 py-3 font-sans text-xs uppercase tracking-nav text-white"
              >
                Resend verification email
              </button>
            </form>
          ) : null}
          <p className="mt-10 text-center font-sans text-sm text-gray-mid">
            Already verified?{" "}
            <Link href={ROUTES.partnersLogin} className={PARTNER_LINK_CLASS}>
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
