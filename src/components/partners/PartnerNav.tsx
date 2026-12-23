"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PARTNER_NAV, isPartnerNavActive } from "@/lib/partner/partner-nav";

export function PartnerNav() {
  const pathname = usePathname();

  return (
    <aside className="hidden border-r border-black/10 pr-8 lg:block">
      <p className="luxury-label mb-4 !text-gray-mid">Partner Platform</p>
      <nav aria-label="Partner navigation">
        <ul className="flex flex-col gap-0.5">
          {PARTNER_NAV.map((item) => {
            const isActive = isPartnerNavActive(pathname, item.href);

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`block max-w-[12rem] border-l-2 py-2 pl-4 font-sans text-sm uppercase leading-snug tracking-nav transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black ${
                    isActive
                      ? "border-black text-black"
                      : "border-transparent text-gray-mid hover:border-black/20 hover:text-black"
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
