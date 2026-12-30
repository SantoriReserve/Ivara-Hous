import type { Metadata } from "next";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import { PartnerPageHeader, PartnerPanel } from "@/components/partners/PartnerPageHeader";
import { PartnerStatusBadge } from "@/components/partners/PartnerStatusBadge";
import { ROUTES } from "@/lib/constants";
import {
  listAttributionSummaries,
  listTravelIntroductions,
} from "@/lib/partner/partner-portal-repository";
import { getPartnerSession } from "@/lib/partner/partner-session";

export const metadata: Metadata = { title: "Customers" };

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Partners see a first name only for travelers they introduced. */
function firstNameOnly(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "Traveler";
}

export default async function PartnerCustomersPage() {
  const { partner } = await getPartnerSession();
  const [attribution, travel] = await Promise.all([
    listAttributionSummaries(partner.id),
    listTravelIntroductions(partner.id, { limit: 200 }),
  ]);

  return (
    <>
      <PartnerPageHeader
        label="Customers"
        title="People you've introduced"
        description="To protect customers, you see limited details only: masked emails for purchases and first names for travel introductions. Ivara Hous handles all follow-up directly."
      />

      <div className="mb-10 grid gap-6 sm:grid-cols-3">
        <PartnerPanel title="Link visits" headingLevel={3}>
          <p className="font-serif text-3xl text-black">{attribution.totals.visitors}</p>
          <p className="mt-2 font-sans text-xs text-gray-mid">Visitors attributed to you.</p>
        </PartnerPanel>
        <PartnerPanel title="Customers" headingLevel={3}>
          <p className="font-serif text-3xl text-black">{attribution.totals.identifiedCustomers}</p>
          <p className="mt-2 font-sans text-xs text-gray-mid">Identified through checkout.</p>
        </PartnerPanel>
        <PartnerPanel title="Purchases" headingLevel={3}>
          <p className="font-serif text-3xl text-black">{attribution.totals.purchases}</p>
          <p className="mt-2 font-sans text-xs text-gray-mid">Attributed to your links.</p>
        </PartnerPanel>
      </div>

      <section aria-labelledby="purchases-heading" className="mb-12">
        <h2 id="purchases-heading" className="mb-4 font-serif text-2xl font-normal text-black">
          Purchases and checkouts
        </h2>
        {attribution.rows.length === 0 ? (
          <PartnerEmptyState
            title="No customers yet"
            description="When someone you've introduced starts or completes checkout, they'll appear here in a masked form. Attribution lasts for the referral window after their visit."
            action={{ href: ROUTES.partnersLinks, label: "View My Links" }}
          />
        ) : (
          <div className="overflow-x-auto border border-black/10 bg-white">
            <table className="w-full min-w-[34rem] border-collapse text-left font-sans text-sm">
              <caption className="sr-only">Attributed customers</caption>
              <thead>
                <tr className="border-b border-black/20 text-black">
                  <th scope="col" className="px-5 py-3 font-medium">Customer</th>
                  <th scope="col" className="px-5 py-3 font-medium">Offer</th>
                  <th scope="col" className="px-5 py-3 font-medium">Date</th>
                  <th scope="col" className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {attribution.rows.map((row) => (
                  <tr key={row.id} className="border-b border-black/10">
                    <td className="px-5 py-4 text-black">{row.customerLabel ?? "Customer"}</td>
                    <td className="px-5 py-4 text-gray-mid">{row.offerSlug?.replace(/-/g, " ") ?? "General"}</td>
                    <td className="px-5 py-4 text-gray-mid">{formatDate(row.attributedAt)}</td>
                    <td className="px-5 py-4">
                      <PartnerStatusBadge
                        status={row.hasPurchase ? "completed" : row.status}
                        label={row.hasPurchase ? "Purchased" : row.status === "active" ? "Referral active" : undefined}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="travel" aria-labelledby="travel-heading">
        <h2 id="travel-heading" className="mb-4 font-serif text-2xl font-normal text-black">
          Travel introductions
        </h2>
        <div className="mb-6 border border-black/10 bg-white p-6">
          <h3 className="font-serif text-xl text-black">How a travel introduction works</h3>
          <ol className="mt-4 space-y-3 font-sans text-sm leading-relaxed text-gray-mid">
            <li>1. Share your travel link. The traveler enters destination, dates, party, budget, and preferences.</li>
            <li>2. The traveler confirms Ivara Hous may contact them. You do not submit someone else’s details.</li>
            <li>3. Ivara Hous reviews the request and handles the booking conversation.</li>
            <li>4. A travel commission is not available yet. Ivara confirms any future booking arrangement before a commission can be considered.</li>
          </ol>
          <p className="mt-4 font-sans text-sm text-black">
            Next action: share the travel link from Links. You do not need to chase the traveler.
          </p>
        </div>
        {travel.length === 0 ? (
          <PartnerEmptyState
            title="No travel introductions yet"
            description="When a traveler submits the introduction form from your travel link, the request appears here. Ivara Hous follows up with them directly."
            action={{ href: ROUTES.partnersLinks, label: "View My Links" }}
          />
        ) : (
          <div className="overflow-x-auto border border-black/10 bg-white">
            <table className="w-full min-w-[34rem] border-collapse text-left font-sans text-sm">
              <caption className="sr-only">Travel introductions</caption>
              <thead>
                <tr className="border-b border-black/20 text-black">
                  <th scope="col" className="px-5 py-3 font-medium">Traveler</th>
                  <th scope="col" className="px-5 py-3 font-medium">Destination</th>
                  <th scope="col" className="px-5 py-3 font-medium">Submitted</th>
                  <th scope="col" className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {travel.map((intro) => (
                  <tr key={intro.id} className="border-b border-black/10">
                    <td className="px-5 py-4 text-black">{firstNameOnly(intro.travelerName)}</td>
                    <td className="px-5 py-4 text-gray-mid">{intro.destination ?? "Not specified"}</td>
                    <td className="px-5 py-4 text-gray-mid">{formatDate(intro.createdAt)}</td>
                    <td className="px-5 py-4">
                      <PartnerStatusBadge status={intro.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-4 font-sans text-xs leading-relaxed text-gray-mid">
          Travel commissions are not available yet. These statuses show progress and do not mean a
          payment is due.
        </p>
      </section>
    </>
  );
}
