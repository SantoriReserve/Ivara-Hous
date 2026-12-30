import type { Metadata } from "next";
import Link from "next/link";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import {
  PARTNER_LINK_CLASS,
  PartnerPageHeader,
  PartnerPanel,
} from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";
import { PARTNER_COMMISSION_DISCLOSURE } from "@/lib/partner/partner-onboarding-content";
import { listActiveOffers } from "@/lib/partner/partner-repository";
import { evaluatePartnerEligibility } from "@/lib/partner/partner-eligibility";
import { getPartnerSession } from "@/lib/partner/partner-session";
import { INTENDED_DIGITAL_COMMISSION_SUMMARY } from "@/lib/partner/partner-compensation-copy";
import type { PartnerOfferKind } from "@/lib/partner/partner-types";

export const metadata: Metadata = { title: "Offers" };

const KIND_LABELS: Record<PartnerOfferKind, string> = {
  digital_product: "Digital program",
  travel_introduction: "Travel introduction",
  hospitality_campaign: "Hospitality campaign",
};

export default async function PartnerOffersPage() {
  const { partner, user } = await getPartnerSession();
  const offers = await listActiveOffers();
  const eligibility = evaluatePartnerEligibility(partner, { emailConfirmed: user.emailConfirmed });

  return (
    <>
      <PartnerPageHeader
        label="Offers"
        title="What you may introduce"
        description="Use only the claims listed here. If a customer asks something not covered, send them to Ivara Hous rather than answering for us."
      />

      {offers.length === 0 ? (
        <PartnerEmptyState
          title="No offers are published yet"
          description="When Ivara Hous publishes an offer for partners, its approved claims and restrictions will appear here."
          action={{ href: ROUTES.partnersResources, label: "View Resources" }}
        />
      ) : (
        <div className="space-y-8">
          {offers.map((offer) => (
            <article id={offer.kind} key={offer.id} className="border border-black/10 bg-white p-6 sm:p-8">
              <p className="luxury-label mb-3 !text-gray-mid">{KIND_LABELS[offer.kind]}</p>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="font-serif text-2xl font-normal tracking-tight text-black sm:text-3xl">
                  {offer.title}
                </h2>
                <p className="font-sans text-sm text-gray-mid">{offer.priceLabel}</p>
              </div>
              <p className="mt-4 max-w-prose font-sans text-sm leading-relaxed text-gray-mid">
                {offer.shortDescription}
              </p>

              <dl className="mt-8 grid gap-6 font-sans text-sm leading-relaxed md:grid-cols-2">
                {offer.deliverables && (
                  <div>
                    <dt className="font-medium text-black">What the customer receives</dt>
                    <dd className="mt-1 text-gray-mid">{offer.deliverables}</dd>
                  </div>
                )}
                {offer.approvedClaims && (
                  <div>
                    <dt className="font-medium text-black">Approved claims</dt>
                    <dd className="mt-1 text-gray-mid">{offer.approvedClaims}</dd>
                  </div>
                )}
                {offer.restrictions && (
                  <div>
                    <dt className="font-medium text-black">Restrictions</dt>
                    <dd className="mt-1 text-gray-mid">{offer.restrictions}</dd>
                  </div>
                )}
                {offer.refundNotes && (
                  <div>
                    <dt className="font-medium text-black">Refunds</dt>
                    <dd className="mt-1 text-gray-mid">{offer.refundNotes}</dd>
                  </div>
                )}
                <div>
                  <dt className="font-medium text-black">Commissions</dt>
                  <dd className="mt-1 text-gray-mid">
                    {offer.kind === "digital_product"
                      ? `${INTENDED_DIGITAL_COMMISSION_SUMMARY} A recorded commission is not a payment.`
                      : "Not commission-ready. Introductions can be tracked, and no commission is calculated until commercial terms exist."}
                  </dd>
                </div>
              </dl>

              <div className="mt-8 border-t border-black/10 pt-5 font-sans text-sm">
                <p className="mb-3 text-gray-mid">
                  {offer.kind === "digital_product" &&
                    "Next: copy your tracked plan link. A purchase can earn a commission only after it is eligible and verified."}
                  {offer.kind === "travel_introduction" &&
                    `Next: share the travel link. The traveler submits their own details and consent. Ivara handles booking.${offer.commissionsEnabled ? "" : " Travel commissions are not available yet."}`}
                  {offer.kind === "hospitality_campaign" &&
                    `Next: register the prospect or share the hospitality link. Ivara qualifies the lead. Creator details appear only after Ivara authorizes them.${offer.commissionsEnabled ? "" : " Campaign commissions are not available yet."}`}
                </p>
                {eligibility.onboarding.eligible ? (
                  <>
                    <Link href={ROUTES.partnersLinks} className={PARTNER_LINK_CLASS}>
                      Get your link for this offer
                    </Link>
                    {!eligibility.digital.eligible && offer.kind === "digital_product" ? (
                      <p className="mt-3 text-gray-mid">
                        Onboarding is complete. Live earning is not enabled while financial activation is blocked.
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="text-gray-mid">
                    {eligibility.onboarding.blockingReasons[0] ?? "Links unlock after onboarding is complete."}{" "}
                    <Link href={ROUTES.partnersOnboarding} className={PARTNER_LINK_CLASS}>
                      Continue setup
                    </Link>
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <PartnerPanel title="Required disclosure" className="mt-10">
        <p className="font-sans text-sm leading-relaxed text-gray-mid">
          {PARTNER_COMMISSION_DISCLOSURE}
        </p>
      </PartnerPanel>
    </>
  );
}
