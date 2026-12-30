import type { Metadata } from "next";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import { PartnerPageHeader } from "@/components/partners/PartnerPageHeader";
import { PartnerResourceBrowser, type ResourceCard } from "@/components/partners/PartnerResourceBrowser";
import { ROUTES } from "@/lib/constants";
import {
  agreementDraftDocuments,
  offerDocument,
  partnerDocumentDownloadPath,
  partnerDocumentPath,
  resourceDocument,
} from "@/lib/partner/partner-resource-documents";
import { listPartnerResources } from "@/lib/partner/partner-portal-repository";
import { listActiveOffers } from "@/lib/partner/partner-repository";

export const metadata: Metadata = { title: "Resources" };

const OFFER_CATEGORY: Record<string, string> = {
  digital_product: "Creator Development System",
  travel_introduction: "Travel",
  hospitality_campaign: "Hospitality",
};

export default async function PartnerResourcesPage() {
  const [resources, offers] = await Promise.all([listPartnerResources(), listActiveOffers()]);

  const cards: ResourceCard[] = [
    ...offers.map((offer) => {
      const document = offerDocument(offer);
      return {
        id: `offer-${offer.id}`,
        title: document.title,
        category: OFFER_CATEGORY[offer.kind] ?? "Offers",
        summary: document.summary,
        body: document.body,
        version: document.version,
        assetUrl: null,
        missingFile: false,
        documentPath: partnerDocumentPath(document.slug),
        downloadPath: partnerDocumentDownloadPath(document.slug),
      };
    }),
    ...resources.map((resource) => {
      const document = resourceDocument(resource);
      return {
        id: resource.id,
        title: document.title,
        category: resource.category.replace(/_/g, " "),
        summary: document.summary,
        body: document.body,
        version: document.version,
        assetUrl: resource.assetUrl,
        missingFile: !resource.assetUrl,
        documentPath: partnerDocumentPath(document.slug),
        downloadPath: partnerDocumentDownloadPath(document.slug),
      };
    }),
    ...agreementDraftDocuments().map((document) => ({
      id: document.slug,
      title: document.title,
      category: "Draft",
      summary: document.summary,
      body: document.body,
      version: document.version,
      assetUrl: null,
      missingFile: false,
      documentPath: partnerDocumentPath(document.slug),
      downloadPath: partnerDocumentDownloadPath(document.slug),
    })),
  ];

  return (
    <>
      <PartnerPageHeader
        label="Resources"
        title="Approved materials"
        description="Materials Ivara Hous has published for partners. A missing download means that designed file is not available yet. You can still read and print the written version."
        crumbs={[
          { href: ROUTES.partnersDashboard, label: "Overview" },
          { href: ROUTES.partnersResources, label: "Resources" },
        ]}
      />

      {cards.length === 0 ? (
        <PartnerEmptyState
          title="No resources published yet"
          description="Approved briefs and files will appear here. Nothing on this page is a placeholder partnership or testimonial."
        />
      ) : (
        <PartnerResourceBrowser resources={cards} />
      )}
    </>
  );
}
