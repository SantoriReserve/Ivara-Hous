import Link from "next/link";

type PartnerCrumb = { href: string; label: string };

type PartnerPageHeaderProps = {
  label?: string;
  title: string;
  description?: string;
  crumbs?: PartnerCrumb[];
  children?: React.ReactNode;
};

export function PartnerPageHeader({
  label,
  title,
  description,
  crumbs,
  children,
}: PartnerPageHeaderProps) {
  return (
    <header className="mb-10 sm:mb-12">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-4">
          <ol className="flex flex-wrap gap-2 font-sans text-xs uppercase tracking-nav text-gray-mid">
            {crumbs.map((crumb, index) => (
              <li key={crumb.href} className="flex items-center gap-2">
                {index > 0 && <span aria-hidden>/</span>}
                <Link href={crumb.href} className="underline underline-offset-4 hover:text-black">
                  {crumb.label}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {label && <p className="luxury-label mb-3 !text-gray-mid">{label}</p>}
      <h1 className="font-serif text-3xl font-normal tracking-tight text-black sm:text-4xl">
        {title}
      </h1>
      {description && (
        <p className="mt-4 max-w-prose font-sans text-sm leading-relaxed text-gray-mid sm:text-base">
          {description}
        </p>
      )}
      {children && <div className="mt-6">{children}</div>}
    </header>
  );
}

export function PartnerPanel({
  title,
  children,
  className = "",
  headingLevel = 2,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section className={`border border-black/10 bg-white p-6 sm:p-8 ${className}`}>
      {title && (
        <Heading className="mb-4 font-serif text-xl font-normal tracking-tight text-black sm:text-2xl">
          {title}
        </Heading>
      )}
      {children}
    </section>
  );
}

export const PARTNER_LINK_CLASS =
  "text-black underline underline-offset-4 hover:text-gray-mid focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

export const PARTNER_PRIMARY_LINK_CLASS =
  "inline-flex items-center justify-center border border-black bg-black px-6 py-3 font-sans text-xs uppercase tracking-nav text-white transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

export const PARTNER_SECONDARY_LINK_CLASS =
  "inline-flex items-center justify-center border border-black bg-white px-6 py-3 font-sans text-xs uppercase tracking-nav text-black transition-colors hover:bg-black hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";
