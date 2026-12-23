import type { Metadata } from "next";
import Link from "next/link";
import { PartnerLinkTools } from "@/components/partners/PartnerLinkTools";
import { PartnerPageHeader, PartnerPanel } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";
import { isPartnerPublicEnrollmentEnabled } from "@/lib/partner/partner-config";
import { getPartnerLinkOrigin, usernameJoinPath } from "@/lib/partner/partner-public-links";
import { getNetworkAggregate } from "@/lib/partner/partner-repository";
import { getPartnerSession } from "@/lib/partner/partner-session";

export const metadata: Metadata = { title: "Network" };

export default async function PartnerNetworkPage() {
  const { partner } = await getPartnerSession();
  const network = await getNetworkAggregate(partner.id);
  const origin = getPartnerLinkOrigin();
  const enrollmentOpen = isPartnerPublicEnrollmentEnabled();

  const figures = [
    {
      label: "Partners you invited",
      value: network.directInviteCount,
      note: "Direct partners sponsored by you.",
    },
    {
      label: "Of those, eligible to share",
      value: network.directQualifiedCount,
      note: "Completed onboarding.",
    },
    {
      label: "Second level",
      value: network.secondLevelCount,
      note: "Partners sponsored by your direct partners.",
    },
    {
      label: "Your direct sales",
      value: network.directSalesCount,
      note: "Eligible sales attributed to your own links.",
    },
  ];

  return (
    <>
      <PartnerPageHeader
        label="Network"
        title="Aggregate counts only"
        description="This page shows totals, not people. For privacy, no names, emails, or customer details of other partners are shown."
      />

      <dl className="grid gap-6 sm:grid-cols-2">
        {figures.map((figure) => (
          <div key={figure.label} className="border border-black/10 bg-white p-6 sm:p-8">
            <dt className="font-sans text-sm text-gray-mid">{figure.label}</dt>
            <dd className="mt-3 font-serif text-4xl text-black">{figure.value}</dd>
            <p className="mt-3 font-sans text-xs leading-relaxed text-gray-mid">{figure.note}</p>
          </div>
        ))}
      </dl>

      <PartnerPanel title="Invite a partner" className="mt-8">
        <div id="invite">
          <p className="font-sans text-sm leading-relaxed text-gray-mid">
            {enrollmentOpen
              ? "You cannot create an account for someone else. Your join link does not record a customer referral and does not pay a commission. If the visitor registers through that link, your username can be recorded as their sponsor."
              : "Enrollment is not open for self-service registration. An invitation is still required. Your invitation link does not record a customer referral and does not pay a commission."}
          </p>
          {partner.username ? (
            <div className="mt-5">
              <PartnerLinkTools
                label="Partner invitation"
                url={`${origin.origin}${usernameJoinPath(partner.username)}`}
                explanation={
                  enrollmentOpen
                    ? "Opens the join page. This does not pay a commission. Sponsorship is recorded only if the visitor completes registration."
                    : "Opens the invitation page. The visitor still needs an invitation. This does not pay a commission."
                }
                originLabel={origin.label}
              />
            </div>
          ) : (
            <p className="mt-4 font-sans text-sm text-black">
              Next action: choose a username in Settings, then share the invitation link from here.
            </p>
          )}
        </div>
      </PartnerPanel>

      <PartnerPanel title="How to read this" className="mt-8">
        <p className="font-sans text-sm leading-relaxed text-gray-mid">{network.explanation}</p>
        <p className="mt-4 font-sans text-sm leading-relaxed text-gray-mid">
          {enrollmentOpen
            ? "These counts stay at zero until another partner registers through your join link and later generates an eligible customer sale. "
            : "These counts may be zero while invitation-only registration is in effect. "}
          Sponsor commissions apply only to eligible, verified customer sales and are never based on
          sign-ups.{" "}
          <Link
            href={ROUTES.partnersEarnings}
            className="text-black underline underline-offset-4"
          >
            See how commissions work
          </Link>
          .
        </p>
      </PartnerPanel>
    </>
  );
}
