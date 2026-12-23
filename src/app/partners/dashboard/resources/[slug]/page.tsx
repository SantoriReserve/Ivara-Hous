import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintDocumentButton } from "@/components/partners/PrintDocumentButton";
import { ROUTES } from "@/lib/constants";
import { listPartnerResources } from "@/lib/partner/partner-portal-repository";
import {
  agreementDraftDocuments,
  offerDocument,
  partnerDocumentDownloadPath,
  resourceDocument,
} from "@/lib/partner/partner-resource-documents";
import { listActiveOffers } from "@/lib/partner/partner-repository";

type ResourceDocumentPageProps = {
  params: Promise<{ slug: string }>;
};

async function loadDocument(slug: string) {
  const drafts = agreementDraftDocuments();
  const draft = drafts.find((document) => document.slug === slug);
  if (draft) return draft;

  if (slug.startsWith("offer-")) {
    const offerSlug = slug.slice("offer-".length);
    const offer = (await listActiveOffers()).find((item) => item.slug === offerSlug);
    return offer ? offerDocument(offer) : null;
  }

  const resource = (await listPartnerResources()).find((item) => item.slug === slug);
  return resource ? resourceDocument(resource) : null;
}

export async function generateMetadata({ params }: ResourceDocumentPageProps): Promise<Metadata> {
  const { slug } = await params;
  const document = await loadDocument(slug);
  return {
    title: document?.title ?? "Resource",
    robots: { index: false, follow: false },
  };
}

export default async function PartnerResourceDocumentPage({ params }: ResourceDocumentPageProps) {
  const { slug } = await params;
  const document = await loadDocument(slug);
  if (!document) notFound();

  return (
    <article className="partner-document bg-white">
      <style>{`
        @media print {
          header, footer, nav, aside, .no-print { display: none !important; }
          main { padding: 0 !important; }
          .partner-document { border: 0 !important; }
        }
      `}</style>
      <div className="no-print mb-8 flex flex-wrap items-center gap-4">
        <Link href={ROUTES.partnersResources} className="font-sans text-sm text-black underline underline-offset-4">
          All resources
        </Link>
        <PrintDocumentButton />
        <a
          href={partnerDocumentDownloadPath(document.slug)}
          className="border border-black px-4 py-2 font-sans text-[11px] uppercase tracking-nav text-black"
        >
          Download text
        </a>
      </div>
      <p className="font-sans text-xs uppercase tracking-nav text-gray-mid">{document.statusLabel}</p>
      <h1 className="mt-3 font-serif text-4xl font-normal tracking-tight text-black">{document.title}</h1>
      <p className="mt-3 font-sans text-xs text-gray-mid">
        {document.category} · Version {document.version}
      </p>
      {document.summary ? <p className="mt-6 font-sans text-sm text-gray-mid">{document.summary}</p> : null}
      <div className="mt-8 max-w-prose whitespace-pre-line font-sans text-sm leading-relaxed text-black">
        {document.body}
      </div>
    </article>
  );
}
