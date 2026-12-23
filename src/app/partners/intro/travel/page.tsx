import type { Metadata } from "next";
import Link from "next/link";
import { TravelIntroForm } from "@/components/partners/PartnerIntroForms";
import { PARTNER_LINK_CLASS } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";
import { resolveIntroAttribution } from "@/lib/partner/partner-intro";

export const metadata: Metadata = {
  title: "Travel Introduction",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function TravelIntroPage() {
  const attribution = await resolveIntroAttribution("travel_inquiry").catch(() => null);

  return (
    <section className="py-section sm:py-section-md lg:py-section-lg">
      <div className="luxury-container">
        <div className="mx-auto max-w-2xl">
          <p className="luxury-label mb-4 !text-gray-mid">Ivara Hous</p>
          <h1 className="luxury-heading text-3xl sm:text-4xl">Travel Introduction</h1>

          {attribution ? (
            <>
              <p className="luxury-body mt-6">
                Tell us a little about the trip you have in mind. Our team coordinates luxury travel
                under authorized booking arrangements and will follow up with you personally.
              </p>
              <div className="mt-10">
                <TravelIntroForm />
              </div>
            </>
          ) : (
            <div className="mt-6 space-y-4">
              <p className="luxury-body">
                This introduction page is reached through a personal link and has expired or is not
                valid. To plan a trip with Ivara Hous, please contact us directly.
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
