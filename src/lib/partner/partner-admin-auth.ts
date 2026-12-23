import { cache } from "react";
import { getAdminSession, requireAdminUser, type AdminSession } from "@/lib/admin/admin-auth";
import {
  canManageCampaigns,
  canManageFinance,
  canManagePartners,
  canManageTravelOps,
  canViewPartnerAudit,
  getPartnerStaffRolesForAdminSession,
  type PartnerStaffRole,
} from "@/lib/partner/partner-roles";
import { getCurrentUser } from "@/lib/auth/require-user";

export type PartnerStaffCheck = (roles: readonly PartnerStaffRole[]) => boolean;

export type PartnerAdminPageAccess = {
  session: AdminSession;
  roles: PartnerStaffRole[];
};

export type PartnerAdminAccess = PartnerAdminPageAccess & {
  actor: { userId: string | null; email: string };
};

export type PartnerAdminCapabilities = {
  partners: boolean;
  finance: boolean;
  travel: boolean;
  campaigns: boolean;
  audit: boolean;
  /** Exceptions are visible to anyone who can manage partners or finance. */
  exceptions: boolean;
};

export function getPartnerAdminCapabilities(
  roles: readonly PartnerStaffRole[]
): PartnerAdminCapabilities {
  return {
    partners: canManagePartners(roles),
    finance: canManageFinance(roles),
    travel: canManageTravelOps(roles),
    campaigns: canManageCampaigns(roles),
    audit: canViewPartnerAudit(roles),
    exceptions: canManagePartners(roles) || canManageFinance(roles),
  };
}

async function resolveActor(session: AdminSession): Promise<PartnerAdminAccess["actor"]> {
  if (session.mode === "pin") {
    return { userId: null, email: session.email };
  }
  const user = await getCurrentUser();
  return { userId: user?.id ?? null, email: session.email };
}

/**
 * For Server Components under /admin/(protected). Redirects unauthenticated users via
 * requireAdminUser; callers must still check the returned roles for the page they render.
 * Memoized per request so layout/page/actions helpers don't repeat Supabase lookups.
 */
export const getPartnerAdminAccess: () => Promise<PartnerAdminPageAccess> = cache(async () => {
  const session = await requireAdminUser();
  return { session, roles: getPartnerStaffRolesForAdminSession(session) };
});

export type PartnerStaffActionAuth =
  | { ok: true; access: PartnerAdminAccess }
  | { ok: false; error: string };

/**
 * For server actions / route handlers: never redirects, always fails closed.
 * Every mutation re-checks the role; page-level checks are not trusted.
 */
export async function authorizePartnerStaff(
  check: PartnerStaffCheck
): Promise<PartnerStaffActionAuth> {
  const session = await getAdminSession();
  if (!session) {
    return { ok: false, error: "Not authorized." };
  }

  const roles = getPartnerStaffRolesForAdminSession(session);
  if (!check(roles)) {
    return { ok: false, error: "Your staff role does not allow this action." };
  }

  return {
    ok: true,
    access: { session, roles, actor: await resolveActor(session) },
  };
}
