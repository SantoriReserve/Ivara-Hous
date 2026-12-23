import type { Metadata } from "next";
import Link from "next/link";
import { OpportunityIntroForm } from "@/components/partners/PartnerIntroForms";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";
import { resolveIntroAttribution } from "@/lib/partner/partner-intro";

export const metadata: Metadata = {
  title: "Hospitality Introduction",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function OpportunityIntroPage() {
  const attribution = await resolveIntroAttribution("business_opportunity").catch(() => null);

  return (
    <section className="py-section sm:py-section-md lg:py-section-lg">
      <div className="luxury-container">
        <div className="mx-auto max-w-2xl">
          <p className="luxury-label mb-4 !text-gray-mid">Ivara Hous</p>
          <h1 className="luxury-heading text-3xl sm:text-4xl">Hospitality &amp; Creator Campaigns</h1>

          {attribution ? (
            <>
              <p className="luxury-body mt-6">
                Share a few details about your property or brand and what you hope to achieve.
                Ivara Hous will review your enquiry and contact you to discuss whether a creator
                campaign is a good fit.
              </p>
              <div className="mt-10">
                <OpportunityIntroForm />
              </div>
            </>
          ) : (
            <div className="mt-6 space-y-4">
              <p className="luxury-body">
                This introduction page is reached through a personal link and has expired or is not
                valid. To start a conversation with Ivara Hous, please contact us directly.
              </p>
              <p className="font-sans text-sm">
                <Link href={ROUTES.contact} className={PARTNER_LINK_CLASS}>
                  Contact Ivara Hous
                </Link>
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
