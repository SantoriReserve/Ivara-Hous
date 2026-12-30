"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { withTestDataQuery } from "@/lib/admin/admin-test-data";
import { ROUTES } from "@/lib/constants";
import type { PartnerAdminCapabilities } from "@/lib/partner/partner-admin-auth";

type NavItem = {
  href: string;
  label: string;
  /** Match only this exact path (parent section links would otherwise stay active for children). */
  exact?: boolean;
  /** Which partner staff capability is needed to see the link. Pages still enforce it. */
  requires?: keyof PartnerAdminCapabilities;
};

const ADMIN_NAV: NavItem[] = [
  { href: ROUTES.admin, label: "Overview" },
  { href: ROUTES.adminCustomers, label: "Plan Customers" },
  { href: ROUTES.adminRevenue, label: "Revenue" },
  { href: ROUTES.adminConversion, label: "Conversion" },
  { href: ROUTES.adminAnalytics, label: "Analytics" },
  { href: ROUTES.adminSocial, label: "Social Tracker" },
  { href: ROUTES.adminEmails, label: "Email Center" },
  { href: ROUTES.adminAssessments, label: "Assessments" },
  { href: ROUTES.adminPlans, label: "Plan Analytics" },
  { href: ROUTES.adminActivity, label: "Activity" },
  { href: ROUTES.adminCreatorCrm, label: "Creator CRM" },
  { href: ROUTES.adminPartnerCrm, label: "Partner CRM" },
  { href: ROUTES.adminContactInquiries, label: "Contact Inquiries" },
  { href: ROUTES.adminPartnerProgramApplications, label: "Partner Applications" },
];

const PARTNER_PLATFORM_NAV: NavItem[] = [
  { href: ROUTES.adminPartners, label: "Partners", exact: true, requires: "exceptions" },
  { href: ROUTES.adminPartnersInvitations, label: "Invitations", requires: "partners" },
  { href: ROUTES.adminPartnersCommissions, label: "Commissions", requires: "finance" },
  { href: ROUTES.adminPartnersPayouts, label: "Payouts", requires: "finance" },
  { href: ROUTES.adminPartnersTravel, label: "Travel", requires: "travel" },
  { href: ROUTES.adminPartnersOpportunities, label: "Opportunities", requires: "campaigns" },
  { href: ROUTES.adminPartnersExceptions, label: "Exceptions", requires: "exceptions" },
  { href: ROUTES.adminPartnersAudit, label: "Audit Log", requires: "audit" },
];

const FUTURE_MODULES = [
  "Affiliate Tracking",
  "Support Tickets",
  "Revenue Forecasting",
] as const;

export function AdminNav({
  partnerAccess,
  newApplicationCount = 0,
}: {
  /** Omit to show every partner link (pages still enforce roles). */
  partnerAccess?: PartnerAdminCapabilities;
  newApplicationCount?: number;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Defer searchParams-dependent hrefs until after mount so SSR HTML matches the
  // first client render (avoids hydration attribute mismatches in AdminNav).
  const [navReady, setNavReady] = useState(false);
  useEffect(() => {
    setNavReady(true);
  }, []);
  const includeTestData = navReady && searchParams.get("includeTestData") === "true";

  const partnerItems = PARTNER_PLATFORM_NAV.filter(
    (item) => !partnerAccess || !item.requires || partnerAccess[item.requires]
  );

  function renderItem(item: NavItem) {
    const isActive = item.exact
      ? pathname === item.href
      : pathname === item.href || (item.href !== ROUTES.admin && pathname.startsWith(item.href));

    return (
      <li key={item.href} className="shrink-0 lg:shrink">
        <Link
          href={withTestDataQuery(item.href, includeTestData)}
          className={`block border-l-2 py-2 pl-3 font-sans text-xs uppercase tracking-nav transition-colors sm:text-sm lg:pl-4 ${
            isActive
              ? "border-black text-black"
              : "border-transparent text-gray-mid hover:border-black/20 hover:text-black"
          }`}
        >
          {item.label}
          {item.href === ROUTES.adminPartnerProgramApplications && newApplicationCount > 0
            ? ` (${newApplicationCount})`
            : ""}
        </Link>
      </li>
    );
  }

  return (
    <aside className="border-b border-black/10 pb-4 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-8">
      <div className="luxury-label mb-3 hidden text-gray-muted lg:mb-4 lg:block">Command Center</div>
      <nav aria-label="Admin navigation">
        <ul className="flex gap-3 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
          {ADMIN_NAV.map(renderItem)}
        </ul>

        {partnerItems.length > 0 ? (
          <div className="mt-6 border-t border-black/10 pt-5">
            <div className="luxury-label mb-2 hidden text-gray-muted lg:block">Partner Platform</div>
            <ul
              aria-label="Partner Platform"
              className="flex gap-3 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0"
            >
              {partnerItems.map(renderItem)}
            </ul>
          </div>
        ) : null}
      </nav>

      <div className="mt-8 hidden border-t border-black/10 pt-6 lg:block">
        <div className="luxury-label mb-3 text-gray-muted">Future Modules</div>
        <ul className="space-y-2">
          {FUTURE_MODULES.map((module) => (
            <li
              key={module}
              className="font-sans text-xs text-gray-muted"
            >
              {module} · Coming Soon
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
