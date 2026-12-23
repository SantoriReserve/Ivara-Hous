import type { Metadata } from "next";
import Link from "next/link";
import { PartnerSettingsForm } from "@/components/partners/PartnerSettingsForm";
import { PartnerUsernameForm } from "@/components/partners/PartnerUsernameForm";
import {
  PARTNER_LINK_CLASS,
  PartnerPageHeader,
  PartnerPanel,
} from "@/components/partners/PartnerPageHeader";
import { PartnerStatusBadge } from "@/components/partners/PartnerStatusBadge";
import { ROUTES } from "@/lib/constants";
import { PARTNER_AGREEMENT_VERSIONS } from "@/lib/partner/partner-config";
import { PARTNER_AGREEMENT_DEFINITIONS } from "@/lib/partner/partner-onboarding-content";
import { getPartnerSession, isOnboardingComplete } from "@/lib/partner/partner-session";

export const metadata: Metadata = { title: "Settings" };

function formatDate(value: string | null): string {
  if (!value) return "Not accepted";
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default async function PartnerSettingsPage() {
  const { partner } = await getPartnerSession();

  const agreementRows = PARTNER_AGREEMENT_DEFINITIONS.map((agreement) => {
    const accepted = {
      terms: [partner.termsVersionAccepted, partner.termsAcceptedAt],
      privacy: [partner.privacyVersionAccepted, partner.privacyAcceptedAt],
      marketingRules: [partner.marketingRulesVersionAccepted, partner.marketingRulesAcceptedAt],
    }[agreement.key];
    const currentVersion = PARTNER_AGREEMENT_VERSIONS[agreement.key];
    return {
      title: agreement.title,
      acceptedVersion: accepted[0],
      acceptedAt: accepted[1],
      currentVersion,
      isCurrent: accepted[0] === currentVersion,
    };
  });

  return (
    <>
      <PartnerPageHeader
        label="Settings"
        title="Your profile and agreements"
        description="Your email, partner ID, and referral code stay fixed. A username change does not move sponsorship or commissions."
        crumbs={[
          { href: ROUTES.partnersDashboard, label: "Overview" },
          { href: ROUTES.partnersSettings, label: "Settings" },
        ]}
      />

      <PartnerPanel title="Username">
        <PartnerUsernameForm
          username={partner.username}
          showPublicName={partner.onboardingState.showPublicName === true}
        />
        <p className="mt-4 font-sans text-xs leading-relaxed text-gray-mid">
          Change policy: the previous username is retired immediately, still routes to this account,
          and cannot be reassigned. See the username policy in the project docs for the full rule.
        </p>
      </PartnerPanel>

      <PartnerPanel title="Profile" className="mt-8">
        <PartnerSettingsForm
          fullName={partner.fullName}
          timezone={partner.timezone}
          countryCode={partner.countryCode ?? ""}
          activities={partner.intendedActivities}
          channels={partner.marketingChannels}
        />
      </PartnerPanel>

      <PartnerPanel title="Account" className="mt-8">
        <dl className="space-y-4 font-sans text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-gray-mid">Email</dt>
            <dd className="break-all text-black">{partner.email}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-gray-mid">Partner code</dt>
            <dd className="text-black">{partner.referralCode}</dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <dt className="text-gray-mid">Status</dt>
            <dd>
              <PartnerStatusBadge status={partner.accountStatus} />
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-gray-mid">Onboarding</dt>
            <dd className="text-black">
              {isOnboardingComplete(partner) ? (
                "Complete"
              ) : (
                <Link href={ROUTES.partnersOnboarding} className={PARTNER_LINK_CLASS}>
                  Continue onboarding
                </Link>
              )}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-gray-mid">Member since</dt>
            <dd className="text-black">{formatDate(partner.createdAt)}</dd>
          </div>
        </dl>
      </PartnerPanel>

      <PartnerPanel title="Agreements" className="mt-8">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] border-collapse text-left font-sans text-sm">
            <caption className="sr-only">Accepted agreement versions</caption>
            <thead>
              <tr className="border-b border-black/20 text-black">
                <th scope="col" className="py-3 pr-4 font-medium">Agreement</th>
                <th scope="col" className="py-3 pr-4 font-medium">Accepted version</th>
                <th scope="col" className="py-3 font-medium">Accepted on</th>
              </tr>
            </thead>
            <tbody>
              {agreementRows.map((row) => (
                <tr key={row.title} className="border-b border-black/10">
                  <th scope="row" className="py-4 pr-4 font-normal text-black">{row.title}</th>
                  <td className="py-4 pr-4 text-gray-mid">
                    {row.acceptedVersion ?? "—"}
                    {row.acceptedVersion && !row.isCurrent && (
                      <span className="block text-xs">Current version: {row.currentVersion}</span>
                    )}
                  </td>
                  <td className="py-4 text-gray-mid">{formatDate(row.acceptedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-5 font-sans text-xs leading-relaxed text-gray-mid">
          To close your account or ask about your data, open a{" "}
          <Link href={ROUTES.partnersSupport} className={PARTNER_LINK_CLASS}>
            support request
          </Link>
          .
        </p>
      </PartnerPanel>
    </>
  );
}
