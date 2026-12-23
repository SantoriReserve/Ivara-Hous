import type { Metadata } from "next";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import { PartnerSupportForm } from "@/components/partners/PartnerSupportForm";
import { PartnerPageHeader, PartnerPanel } from "@/components/partners/PartnerPageHeader";
import { PartnerStatusBadge } from "@/components/partners/PartnerStatusBadge";
import { SUPPORT_CATEGORY_OPTIONS } from "@/lib/partner/partner-support-options";
import { listSupportTickets } from "@/lib/partner/partner-portal-repository";
import { getPartnerSession } from "@/lib/partner/partner-session";

export const metadata: Metadata = { title: "Support" };

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default async function PartnerSupportPage() {
  const { partner } = await getPartnerSession();
  const tickets = await listSupportTickets(partner.id);
  const categoryLabels = new Map(SUPPORT_CATEGORY_OPTIONS.map((option) => [option.value, option.label]));

  return (
    <>
      <PartnerPageHeader
        label="Support"
        title="Questions and disputes"
        description="Ask a question, dispute a commission, or report an attribution concern. A person at Ivara Hous reviews every request."
      />

      <PartnerPanel title="New request">
        <PartnerSupportForm />
      </PartnerPanel>

      <section aria-labelledby="tickets-heading" className="mt-12">
        <h2 id="tickets-heading" className="mb-4 font-serif text-2xl font-normal text-black">
          Your requests
        </h2>
        {tickets.length === 0 ? (
          <PartnerEmptyState
            title="No requests yet"
            description="Requests you send will be listed here with their current status."
          />
        ) : (
          <ul className="space-y-4">
            {tickets.map((ticket) => (
              <li key={ticket.id} className="border border-black/10 bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-lg font-normal text-black">{ticket.subject}</h3>
                    <p className="mt-1 font-sans text-xs text-gray-mid">
                      {categoryLabels.get(ticket.category) ?? ticket.category} · {formatDate(ticket.createdAt)}
                    </p>
                  </div>
                  <PartnerStatusBadge status={ticket.status} />
                </div>
                <p className="mt-4 line-clamp-3 whitespace-pre-line font-sans text-sm leading-relaxed text-gray-mid">
                  {ticket.body}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
