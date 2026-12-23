import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import { PartnerOpportunityForm } from "@/components/partners/PartnerOpportunityForm";
import { PartnerPageHeader, PartnerPanel } from "@/components/partners/PartnerPageHeader";
import { PartnerStatusBadge } from "@/components/partners/PartnerStatusBadge";
import { ROUTES } from "@/lib/constants";
import {
  isPartnerCampaignCommissionsEnabled,
  getPartnerOpportunityOwnershipDays,
} from "@/lib/partner/partner-config";
import { listOpportunities } from "@/lib/partner/partner-portal-repository";
import { getPartnerSession, isPartnerRestricted } from "@/lib/partner/partner-session";

export const metadata: Metadata = { title: "Opportunities" };

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default async function PartnerOpportunitiesPage() {
  const { partner } = await getPartnerSession();

  if (isPartnerRestricted(partner)) redirect(ROUTES.partnersDashboard);
  if (!partner.salesEligible) redirect(ROUTES.partnersOnboarding);

  const opportunities = await listOpportunities(partner.id);
  const ownershipDays = getPartnerOpportunityOwnershipDays();

  return (
    <>
      <PartnerPageHeader
        label="Opportunities"
        title="Hospitality introductions"
        description="Introduce a hotel, resort, or brand that may benefit from Ivara Hous creator campaigns. Ivara Hous controls proposals, contracts, creator approvals, and delivery."
      />

      <section aria-labelledby="opps-heading" className="mb-12">
        <h2 id="opps-heading" className="mb-4 font-serif text-2xl font-normal text-black">
          Your registrations
        </h2>
        {opportunities.length === 0 ? (
          <PartnerEmptyState
            title="No opportunities registered"
            description="Register a prospect below. If you share your hospitality link instead, prospects who complete the form are added here automatically."
          />
        ) : (
          <div className="overflow-x-auto border border-black/10 bg-white">
            <table className="w-full min-w-[36rem] border-collapse text-left font-sans text-sm">
              <caption className="sr-only">Registered hospitality opportunities</caption>
              <thead>
                <tr className="border-b border-black/20 text-black">
                  <th scope="col" className="px-5 py-3 font-medium">Company</th>
                  <th scope="col" className="px-5 py-3 font-medium">Contact</th>
                  <th scope="col" className="px-5 py-3 font-medium">Registered</th>
                  <th scope="col" className="px-5 py-3 font-medium">Held until</th>
                  <th scope="col" className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {opportunities.map((opportunity) => (
                  <tr key={opportunity.id} className="border-b border-black/10">
                    <td className="px-5 py-4 text-black">
                      {opportunity.companyName}
                      {opportunity.propertyName && (
                        <span className="block text-xs text-gray-mid">{opportunity.propertyName}</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-gray-mid">{opportunity.contactName}</td>
                    <td className="px-5 py-4 text-gray-mid">{formatDate(opportunity.createdAt)}</td>
                    <td className="px-5 py-4 text-gray-mid">
                      {opportunity.ownershipExpiresAt ? formatDate(opportunity.ownershipExpiresAt) : "—"}
                    </td>
                    <td className="px-5 py-4">
                      <PartnerStatusBadge status={opportunity.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-4 font-sans text-xs leading-relaxed text-gray-mid">
          {isPartnerCampaignCommissionsEnabled()
            ? "Campaign commissions apply only after an approved project budget and schedule."
            : "Campaign commissions are not available yet. Registrations are tracked, and no commission is calculated."}{" "}
          If another registration overlaps, Ivara Hous reviews ownership.
        </p>
      </section>

      <div id="register">
      <PartnerPanel title="Register a prospect">
        <ol className="mb-6 space-y-2 font-sans text-sm leading-relaxed text-gray-mid">
          <li>1. Enter the company and the contact you have permission to share.</li>
          <li>2. Ivara Hous checks for a duplicate registration and reviews qualification.</li>
          <li>3. Approved outreach and creator information are shared with you only when authorized.</li>
          <li>4. At each status, Ivara Hous owns the next step. You can see that status here.</li>
        </ol>
        <p className="mb-6 font-sans text-sm leading-relaxed text-gray-mid">
          Share only contact details you have permission to share. Registering holds the introduction
          for {ownershipDays} days while Ivara Hous follows up.
        </p>
        <PartnerOpportunityForm ownershipDays={ownershipDays} />
        <p className="mt-4 font-sans text-xs leading-relaxed text-gray-mid">
          Next action after you submit: wait for Ivara Hous to qualify the lead. Do not contact
          creators or send a proposal yourself. Campaign commissions are not available yet.
        </p>
      </PartnerPanel>
      </div>
    </>
  );
}
