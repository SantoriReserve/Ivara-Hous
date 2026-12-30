import { PARTNER_AGREEMENT_DEFINITIONS } from "@/lib/partner/partner-onboarding-content";
import type { PartnerOffer } from "@/lib/partner/partner-types";
import type { PartnerResource } from "@/lib/partner/partner-portal-repository";

export type PartnerDocumentStatus = "draft" | "current-guidance";

export type PartnerDocument = {
  slug: string;
  title: string;
  category: string;
  summary: string;
  body: string;
  version: string;
  status: PartnerDocumentStatus;
  statusLabel: string;
};

const DRAFT_STATUS = "Draft — current required wording, not an externally approved legal document";
const GUIDANCE_STATUS = "Current offer guidance. Not a contract or a commission offer.";

const SEEDED_RESOURCES: Record<string, Pick<PartnerDocument, "title" | "category" | "summary" | "body" | "version">> = {
  "commission-disclosure-v1": {
    title: "Required Commission Disclosure",
    category: "compliance",
    summary: "Plain-language disclosure partners must use when discussing earnings.",
    body: "Ivara Hous partners may earn commissions on eligible customer purchases and approved projects. Earnings are not guaranteed. Registration or inviting others does not create income. Commissions depend on eligible verified sales, refunds, and program rules.",
    version: "1.0",
  },
  "marketing-rules-v1": {
    title: "Partner Marketing Rules",
    category: "compliance",
    summary: "Approved claims and prohibited recruitment-style marketing.",
    body: "Use only approved product claims. Do not promise income, free luxury stays, creator placements, or guaranteed results. Do not present the program as employment, franchise ownership, or a get-rich opportunity.",
    version: "1.0",
  },
  "cds-offer-brief": {
    title: "Creator Development Plan — Offer Brief",
    category: "offers",
    summary: "How to explain the 40-Day Creator Development Plan.",
    body: "Position the plan as a structured development system for creators preparing for luxury hospitality partnerships. Emphasize clarity, process, and preparation—not guaranteed collaborations.",
    version: "1.0",
  },
};

function isDraftSlug(slug: string): boolean {
  return slug.startsWith("draft-") || slug === "commission-disclosure-v1" || slug === "marketing-rules-v1";
}

function withStatus(slug: string, document: Omit<PartnerDocument, "slug" | "status" | "statusLabel">): PartnerDocument {
  const draft = isDraftSlug(slug);
  return {
    slug,
    ...document,
    status: draft ? "draft" : "current-guidance",
    statusLabel: draft ? DRAFT_STATUS : GUIDANCE_STATUS,
  };
}

export function agreementDraftDocuments(): PartnerDocument[] {
  return PARTNER_AGREEMENT_DEFINITIONS.map((agreement) =>
    withStatus(`draft-${agreement.key}`, {
      title: agreement.title,
      category: "draft",
      summary: "Draft summary shown during onboarding.",
      body: agreement.summary.join("\n\n"),
      version: "2026-07-01",
    })
  );
}

export function resourceDocument(resource: PartnerResource): PartnerDocument {
  const seeded = SEEDED_RESOURCES[resource.slug];
  return withStatus(resource.slug, {
    title: resource.title || seeded?.title || resource.slug,
    category: resource.category || seeded?.category || "resources",
    summary: resource.summary || seeded?.summary || "",
    body: resource.bodyMarkdown.trim() || seeded?.body || "",
    version: resource.version || seeded?.version || "1.0",
  });
}

export function offerDocument(offer: PartnerOffer): PartnerDocument {
  const body = [offer.deliverables, offer.approvedClaims, offer.restrictions, offer.refundNotes]
    .filter((part) => part && part.trim())
    .join("\n\n");
  return withStatus(`offer-${offer.slug}`, {
    title: offer.title,
    category: offer.kind,
    summary: offer.shortDescription,
    body,
    version: "Offer",
  });
}

export function renderPartnerDocumentText(document: PartnerDocument): string {
  return [
    document.status === "draft" ? "DRAFT" : "CURRENT GUIDANCE",
    document.title,
    `Status: ${document.statusLabel}`,
    `Category: ${document.category}`,
    `Version: ${document.version}`,
    "",
    document.summary,
    "",
    document.body,
    "",
    "Ivara Hous. Do not add claims that are not written here.",
  ].join("\n");
}

export function partnerDocumentPath(slug: string): string {
  return `/partners/dashboard/resources/${slug}`;
}

export function partnerDocumentDownloadPath(slug: string): string {
  return `/partners/dashboard/resources/${slug}/download`;
}
