import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  PARTNER_LINK_CLASS,
  PARTNER_PRIMARY_LINK_CLASS,
} from "@/components/partners/PartnerPageHeader";
import { getCurrentUser } from "@/lib/auth/require-user";
import { ROUTES } from "@/lib/constants";
import {
  getPartnerEnrollmentStatusLabel,
  isPartnerPlatformEnabled,
  isPartnerPublicEnrollmentEnabled,
} from "@/lib/partner/partner-config";

export const metadata: Metadata = {
  title: "Private Access",
  robots: { index: false, follow: false },
};

export default async function PartnersLandingPage() {
  if (!isPartnerPlatformEnabled()) {
    redirect(ROUTES.home);
  }

  const user = await getCurrentUser().catch(() => null);
  const enrollmentOpen = isPartnerPublicEnrollmentEnabled();

  return (
    <section className="py-section sm:py-section-md lg:py-section-lg">
      <div className="luxury-container">
        <div className="mx-auto max-w-2xl">
          <p className="luxury-label mb-6 !text-gray-mid">Private</p>
          <h1 className="luxury-heading text-4xl sm:text-5xl">Partner Platform</h1>
          <p className="luxury-body-lg mt-8">
            This area is for Ivara Hous partners. Sign in to review your offers, links, and
            account status.
          </p>

          <div className="mt-10 flex flex-wrap items-center gap-6">
            {user ? (
              <Link href={ROUTES.partnersDashboard} className={PARTNER_PRIMARY_LINK_CLASS}>
                Open Dashboard
              </Link>
            ) : (
              <Link href={ROUTES.partnersLogin} className={PARTNER_PRIMARY_LINK_CLASS}>
                Sign In
              </Link>
            )}
          </div>

          <div className="mt-12 border-t border-black/10 pt-8">
            <h2 className="font-serif text-xl font-normal tracking-tight text-black">
              {enrollmentOpen ? "Access" : "By invitation only"}
            </h2>
            <p className="mt-3 font-sans text-sm leading-relaxed text-gray-mid">
              {getPartnerEnrollmentStatusLabel()}
              {!enrollmentOpen &&
                " If Ivara Hous has sent you an invitation code, you can use it to create your partner account."}
            </p>
            {!user && (
              <p className="mt-4 font-sans text-sm text-gray-mid">
                {enrollmentOpen ? "Ready to join? " : "Have an invitation code? "}
                <Link href={ROUTES.partnersRegister} className={PARTNER_LINK_CLASS}>
                  Create your account
                </Link>
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
