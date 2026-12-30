import { NextResponse } from "next/server";
import { getPartnerSession } from "@/lib/partner/partner-session";
import { listPartnerResources } from "@/lib/partner/partner-portal-repository";
import {
  agreementDraftDocuments,
  offerDocument,
  renderPartnerDocumentText,
  resourceDocument,
} from "@/lib/partner/partner-resource-documents";
import { listActiveOffers } from "@/lib/partner/partner-repository";

export const dynamic = "force-dynamic";

async function loadDocument(slug: string) {
  const draft = agreementDraftDocuments().find((document) => document.slug === slug);
  if (draft) return draft;
  if (slug.startsWith("offer-")) {
    const offer = (await listActiveOffers()).find((item) => item.slug === slug.slice("offer-".length));
    return offer ? offerDocument(offer) : null;
  }
  const resource = (await listPartnerResources()).find((item) => item.slug === slug);
  return resource ? resourceDocument(resource) : null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  await getPartnerSession();
  const { slug } = await context.params;
  const document = await loadDocument(slug);
  if (!document) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const filename = `${document.slug}.txt`;
  return new NextResponse(renderPartnerDocumentText(document), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
