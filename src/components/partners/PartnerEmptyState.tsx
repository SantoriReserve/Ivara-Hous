import Link from "next/link";

type PartnerEmptyStateProps = {
  title: string;
  description: string;
  action?: { href: string; label: string };
  children?: React.ReactNode;
};

export function PartnerEmptyState({ title, description, action, children }: PartnerEmptyStateProps) {
  return (
    <div className="border border-dashed border-black/20 bg-white px-6 py-10 sm:px-10 sm:py-12">
      <h3 className="font-serif text-xl font-normal tracking-tight text-black sm:text-2xl">
        {title}
      </h3>
      <p className="mt-3 max-w-prose font-sans text-sm leading-relaxed text-gray-mid">
        {description}
      </p>
      {children && <div className="mt-6">{children}</div>}
      {action && (
        <Link
          href={action.href}
          className="mt-6 inline-flex border border-black bg-black px-6 py-3 font-sans text-xs uppercase tracking-nav text-white transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
