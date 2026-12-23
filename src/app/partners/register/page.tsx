import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PartnerRegisterForm } from "@/components/partners/PartnerRegisterForm";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { getCurrentUser } from "@/lib/auth/require-user";
import { ROUTES, SITE_NAME } from "@/lib/constants";
import {
  getPartnerEnrollmentStatusLabel,
  isPartnerInvitationRequired,
  isPartnerPlatformEnabled,
  isPartnerPublicEnrollmentEnabled,
} from "@/lib/partner/partner-config";
import { sanitizePartnerInvitationCode } from "@/lib/partner/partner-program";
import { getPartnerByUserId } from "@/lib/partner/partner-repository";
import { isOnboardingComplete } from "@/lib/partner/partner-session";
import { isTestMoneyPreviewEnabled } from "@/lib/partner/payout-simulation";

export const metadata: Metadata = {
  title: { absolute: `Join Ivara Partners | ${SITE_NAME}` },
  robots: { index: isPartnerPublicEnrollmentEnabled(), follow: false },
};

type PartnerRegisterPageProps = {
  searchParams: Promise<{ code?: string; invite?: string; sponsor?: string }>;
};

export default async function PartnerRegisterPage({ searchParams }: PartnerRegisterPageProps) {
  if (!isPartnerPlatformEnabled()) {
    redirect(ROUTES.home);
  }

  const params = await searchParams;
  const invitationRequired = isPartnerInvitationRequired();
  const defaultCode = sanitizePartnerInvitationCode(params.code ?? params.invite) ?? "";
  const defaultSponsor = (params.sponsor ?? "").trim().slice(0, 64);

  const user = await getCurrentUser().catch(() => null);
  if (user && !user.emailConfirmed) {
    redirect(ROUTES.partnersVerifyEmail);
  }
  if (user) {
    const partner = await getPartnerByUserId(user.id).catch(() => null);
    if (partner) {
      redirect(
        isOnboardingComplete(partner) ? ROUTES.partnersDashboard : ROUTES.partnersOnboarding
      );
    }
  }

  return (
    <section className="py-section sm:py-section-md lg:py-section-lg">
      <div className="luxury-container">
        <div className="mx-auto max-w-lg">
          <p className="luxury-label mb-4 text-center !text-gray-mid">Ivara Partner Program</p>
          <h1 className="text-center font-serif text-3xl font-normal tracking-tight text-black sm:text-4xl">
            Join Ivara Partners
          </h1>
          <p className="mt-4 text-center font-sans text-sm leading-relaxed text-gray-mid">
            Create your account, verify your email, and continue into guided onboarding. Joining does
            not activate commission earning or payouts.
          </p>
          <p className="mt-3 text-center font-sans text-xs text-gray-mid">
            {getPartnerEnrollmentStatusLabel()}
          </p>
          {isTestMoneyPreviewEnabled() ? (
            <p className="mt-3 text-center font-sans text-xs text-black">
              Local test-money preview. Registration here does not charge a card or send a payout.
            </p>
          ) : null}

          <div className="mt-10">
            <PartnerRegisterForm
              invitationRequired={invitationRequired}
              defaultInvitationCode={defaultCode}
              defaultSponsorReference={defaultSponsor}
              signedInEmail={user?.email}
            />
          </div>

          {!user && (
            <p className="mt-10 text-center font-sans text-sm text-gray-mid">
              Already have an account?{" "}
              <Link href={ROUTES.partnersLogin} className={PARTNER_LINK_CLASS}>
                Sign in
              </Link>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
