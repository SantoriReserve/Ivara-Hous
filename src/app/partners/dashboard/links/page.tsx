import type { Metadata } from "next";
import { EnsureLinksButton } from "@/components/partners/EnsureLinksButton";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import { PartnerLinkTools } from "@/components/partners/PartnerLinkTools";
import { PartnerPageHeader, PartnerPanel } from "@/components/partners/PartnerPageHeader";
import { PartnerStatusBadge } from "@/components/partners/PartnerStatusBadge";
import { ROUTES } from "@/lib/constants";
import { isPartnerPublicEnrollmentEnabled } from "@/lib/partner/partner-config";
import { PARTNER_COMMISSION_DISCLOSURE } from "@/lib/partner/partner-onboarding-content";
import {
  OFFER_SEGMENT_COPY,
  getPartnerLinkOrigin,
  offerSegmentForLinkType,
  usernameJoinPath,
  usernameOfferPath,
} from "@/lib/partner/partner-public-links";
import { listPartnerLinks, listActiveOffers } from "@/lib/partner/partner-repository";
import { getPartnerSession, isPartnerRestricted } from "@/lib/partner/partner-session";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Links" };

const LINK_TYPE_LABELS = {
  product_purchase: "Creator Development Plan",
  travel_inquiry: "Travel introduction form",
  business_opportunity: "Hospitality introduction form",
  partner_invitation: "Partner invitation",
} as const;

export default async function PartnerLinksPage() {
  const { partner } = await getPartnerSession();

  if (isPartnerRestricted(partner)) redirect(ROUTES.partnersDashboard);
  if (!partner.salesEligible) redirect(ROUTES.partnersOnboarding);

  const [links, offers] = await Promise.all([listPartnerLinks(partner.id), listActiveOffers()]);
  const origin = getPartnerLinkOrigin();
  const offerTitles = new Map(offers.map((offer) => [offer.id, offer.title]));
  const visibleLinks = links.filter((link) => link.linkType !== "partner_invitation");

  return (
    <>
      <PartnerPageHeader
        label="Links"
        title="Your personal links"
        description="Username links and the older referral-code links both record a visit on this site. Production addresses are shown only when this environment is the production origin."
        crumbs={[
          { href: ROUTES.partnersDashboard, label: "Overview" },
          { href: ROUTES.partnersLinks, label: "Links" },
        ]}
      />

      {visibleLinks.length === 0 ? (
        <PartnerEmptyState
          title="You don't have any links yet"
          description="Create your links to get one for each active offer. You can do this at any time."
        >
          <EnsureLinksButton />
        </PartnerEmptyState>
      ) : (
        <ul className="space-y-6">
          {visibleLinks.map((link) => {
            const segment = offerSegmentForLinkType(link.linkType);
            const usernameUrl =
              partner.username && segment
                ? `${origin.origin}${usernameOfferPath(partner.username, segment)}`
                : null;
            const codeUrl = `${origin.origin}${ROUTES.partnersR}/${link.code}`;
            const copy = segment ? OFFER_SEGMENT_COPY[segment] : null;
            return (
              <li
                key={link.id}
                id={segment ?? link.linkType}
                className="border border-black/10 bg-white p-6 sm:p-8"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-serif text-xl font-normal tracking-tight text-black sm:text-2xl">
                      {(link.offerId && offerTitles.get(link.offerId)) || link.label}
                    </h2>
                    <p className="mt-1 font-sans text-sm text-gray-mid">
                      {LINK_TYPE_LABELS[link.linkType]}
                    </p>
                  </div>
                  <PartnerStatusBadge
                    status={link.isActive ? "active" : "inactive"}
                    tone={link.isActive ? "active" : "muted"}
                  />
                </div>
                <div className="mt-6 space-y-6">
                  {usernameUrl && copy ? (
                    <PartnerLinkTools
                      label={link.label}
                      url={usernameUrl}
                      explanation={copy.explanation}
                      originLabel={origin.label}
                    />
                  ) : (
                    <p className="font-sans text-sm text-gray-mid">
                      Choose a username in Settings to publish a readable link. The referral-code link below already works.
                    </p>
                  )}
                  <PartnerLinkTools
                    label={`${link.label} referral code`}
                    url={codeUrl}
                    explanation="Existing referral-code link. It attributes the same way as your username link."
                    originLabel={origin.label}
                  />
                </div>
                <p className="mt-2 font-sans text-xs text-gray-mid">
                  {link.clickCount} {link.clickCount === 1 ? "visit" : "visits"} recorded
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {visibleLinks.length > 0 && (
        <div className="mt-8">
          <p className="mb-3 font-sans text-sm text-gray-mid">
            New offers added later get a link when you create your links again.
          </p>
          <EnsureLinksButton label="Refresh My Links" />
        </div>
      )}

      <PartnerPanel title="General referral link" className="mt-10">
        <p className="mb-5 font-sans text-sm leading-relaxed text-gray-mid">
          This simple link points to the 40-Day Creator Development Plan and uses your partner
          code. It is separate from partner invitations.
        </p>
        <PartnerLinkTools
          label="General referral"
          url={`${origin.origin}${ROUTES.partnersR}/${partner.referralCode}`}
          explanation="Opens the plan and records a general referral. It does not invite someone to become a partner."
          originLabel={origin.label}
        />
      </PartnerPanel>

      <PartnerPanel title="Partner invitation link" className="mt-6" >
        <p className="mb-5 font-sans text-sm leading-relaxed text-gray-mid">
          {isPartnerPublicEnrollmentEnabled()
            ? "This is not a customer referral. Opening this link does not pay a commission. If the visitor completes registration, your username can be recorded as their sponsor."
            : "This is not a customer referral. While enrollment is closed, the visitor still needs an invitation. Opening this link does not pay a commission."}
        </p>
        {partner.username ? (
          <PartnerLinkTools
            label="Partner invitation"
            url={`${origin.origin}${usernameJoinPath(partner.username)}`}
            explanation="Opens the private invitation page. No email or legal name is shown unless you allow your username to appear."
            originLabel={origin.label}
          />
        ) : (
          <p className="font-sans text-sm text-gray-mid">Choose a username in Settings to publish an invitation link.</p>
        )}
      </PartnerPanel>

      <PartnerPanel title="When you share a link" className="mt-6">
        <ul className="space-y-3 font-sans text-sm leading-relaxed text-gray-mid">
          <li>— Include the disclosure below, in your own words or as written.</li>
          <li>— Only share with people who would genuinely benefit. No unsolicited bulk messaging.</li>
          <li>— Use approved claims only. Never promise income, stays, or placements.</li>
        </ul>
        <p className="mt-5 border-l-2 border-black pl-4 font-sans text-sm leading-relaxed text-black">
          {PARTNER_COMMISSION_DISCLOSURE}
        </p>
      </PartnerPanel>
    </>
  );
}
