import type { Metadata } from "next";
import { AdminShell } from "@/components/admin/AdminShell";
import { countNewPartnerProgramApplications } from "@/lib/partner/partner-program-application-admin";
import {
  getPartnerAdminAccess,
  getPartnerAdminCapabilities,
} from "@/lib/partner/partner-admin-auth";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

export default async function AdminProtectedLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Redirects unauthenticated users (requireAdminUser) and memoizes the lookup for pages.
  const { session, roles } = await getPartnerAdminAccess();
  let newApplicationCount = 0;
  try {
    newApplicationCount = await countNewPartnerProgramApplications();
  } catch {
    newApplicationCount = 0;
  }
  return (
    <AdminShell
      userEmail={session.email}
      accessMode={session.mode}
      partnerAccess={getPartnerAdminCapabilities(roles)}
      newApplicationCount={newApplicationCount}
    >
      {children}
    </AdminShell>
  );
}
