import type { Metadata } from "next";
import Link from "next/link";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";
import {
  getPartnerEnrollmentStatusLabel,
  isPartnerInvitationRequired,
  isPartnerPublicEnrollmentEnabled,
} from "@/lib/partner/partner-config";
import { findUsernameOwner, getPartnerById } from "@/lib/partner/partner-repository";

export const metadata: Metadata = {
  title: "Join Ivara Partners",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ username: string }> };

/**
 * Partner invitation entry. This is not a customer referral.
 * A username never creates an account. When enrollment is open, the current
 * username is passed through so sponsorship can be recorded at registration.
 */
export default async function JoinUsernamePage({ params }: PageProps) {
  const { username: raw } = await params;
  const username = decodeURIComponent(raw).trim().toLowerCase();
  let publicHandle: string | null = null;
  let sponsorUsername: string | null = null;

  try {
    const owner = await findUsernameOwner(username);
    if (owner) {
      const partner = await getPartnerById(owner.partnerId);
      if (partner && partner.accountStatus !== "closed" && partner.accountStatus !== "restricted") {
        sponsorUsername = partner.username ?? owner.username ?? username;
        const showName = partner.onboardingState.showPublicName === true;
        if (showName && partner.username) {
          publicHandle = partner.username;
        }
      }
    }
  } catch {
    publicHandle = null;
    sponsorUsername = null;
  }

  const invitationRequired = isPartnerInvitationRequired();
  const enrollmentOpen = isPartnerPublicEnrollmentEnabled();
  const registerQuery = new URLSearchParams();
  if (sponsorUsername) registerQuery.set("sponsor", sponsorUsername);
  const registerHref = registerQuery.toString()
    ? `${ROUTES.partnersRegister}?${registerQuery.toString()}`
    : ROUTES.partnersRegister;

  return (
    <section className="py-section">
      <div className="luxury-container">
        <div className="mx-auto max-w-lg border border-black/10 bg-white p-8 sm:p-10">
          <p className="luxury-label mb-3 !text-gray-mid">Ivara Partner Program</p>
          <h1 className="font-serif text-3xl font-normal tracking-tight text-black">
            {enrollmentOpen ? "Join Ivara Partners" : "Partner invitation"}
          </h1>
          <p className="mt-4 font-sans text-sm leading-relaxed text-gray-mid">
            {getPartnerEnrollmentStatusLabel()}{" "}
            {invitationRequired
              ? "This link does not create an account. You still need an invitation."
              : "Continue to registration to create your account. Joining does not activate commission earning."}
          </p>
          {publicHandle ? (
            <p className="mt-4 font-sans text-sm text-black">Shared by @{publicHandle}</p>
          ) : (
            <p className="mt-4 font-sans text-sm text-gray-mid">
              No personal details are shown for this link.
            </p>
          )}
          <Link href={registerHref} className={`mt-8 ${PARTNER_LINK_CLASS}`}>
            Continue to registration
          </Link>
        </div>
      </div>
    </section>
  );
}
