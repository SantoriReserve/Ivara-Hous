import type { Metadata } from "next";
import { PartnerShell } from "@/components/partners/PartnerShell";
import { getPartnerSession } from "@/lib/partner/partner-session";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PartnerDashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { partner } = await getPartnerSession();

  return <PartnerShell partner={partner}>{children}</PartnerShell>;
}
