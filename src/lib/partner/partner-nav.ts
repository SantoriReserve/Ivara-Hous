import { ROUTES } from "@/lib/constants";

export type PartnerNavItem = {
  href: string;
  label: string;
  description: string;
};

/** Private Partner Platform navigation. Never merge into public NAV_LINKS / FOOTER_LINKS. */
export const PARTNER_NAV: PartnerNavItem[] = [
  { href: ROUTES.partnersDashboard, label: "Overview", description: "Your status and next steps" },
  { href: ROUTES.partnersOffers, label: "Offers", description: "What you may introduce" },
  { href: ROUTES.partnersLinks, label: "Links", description: "Your personal links" },
  { href: ROUTES.partnersCustomers, label: "Customers", description: "Attributed introductions" },
  {
    href: ROUTES.partnersOpportunities,
    label: "Opportunities",
    description: "Hospitality introductions",
  },
  { href: ROUTES.partnersNetwork, label: "Network", description: "Aggregate counts only" },
  { href: ROUTES.partnersEarnings, label: "Earnings", description: "Commission statuses" },
  { href: ROUTES.partnersPayouts, label: "Payouts", description: "Payout availability" },
  { href: ROUTES.partnersResources, label: "Resources", description: "Approved materials" },
  { href: ROUTES.partnersSupport, label: "Support", description: "Questions and disputes" },
  { href: ROUTES.partnersSettings, label: "Settings", description: "Profile and agreements" },
];

export function isPartnerNavActive(pathname: string, href: string): boolean {
  if (href === ROUTES.partnersDashboard) {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
