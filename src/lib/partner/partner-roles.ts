import { isAdminEmail, normalizeAdminEmail, type AdminSession } from "@/lib/admin/admin-auth";

export type PartnerStaffRole = "founder" | "operations" | "finance" | "content" | "partner";

type EnvRole = Exclude<PartnerStaffRole, "partner">;

const ROLE_ENV: Record<EnvRole, string> = {
  founder: "PARTNER_FOUNDER_EMAILS",
  operations: "PARTNER_OPERATIONS_EMAILS",
  finance: "PARTNER_FINANCE_EMAILS",
  content: "PARTNER_CONTENT_EMAILS",
};

function parseEmailList(name: string): Set<string> {
  const raw = process.env[name];
  if (!raw) {
    return new Set();
  }

  return new Set(
    raw
      .split(",")
      .map((email) => email.trim())
      .filter(Boolean)
      .map((email) => normalizeAdminEmail(email))
  );
}

/** Staff roles for an email. Admin allowlist emails act as founder + operations. */
export function getPartnerStaffRoles(email: string | null | undefined): PartnerStaffRole[] {
  if (!email) {
    return [];
  }

  const normalized = normalizeAdminEmail(email);
  const roles = new Set<PartnerStaffRole>();

  for (const role of Object.keys(ROLE_ENV) as EnvRole[]) {
    if (parseEmailList(ROLE_ENV[role]).has(normalized)) {
      roles.add(role);
    }
  }

  if (isAdminEmail(email)) {
    roles.add("founder");
    roles.add("operations");
  }

  return [...roles];
}

/** PIN owner sessions have no real email, so they receive founder + operations. */
export function getPartnerStaffRolesForAdminSession(session: AdminSession): PartnerStaffRole[] {
  if (session.mode === "pin") {
    return ["founder", "operations"];
  }
  return getPartnerStaffRoles(session.email);
}

type Roles = readonly PartnerStaffRole[];

function hasAny(roles: Roles, allowed: readonly PartnerStaffRole[]): boolean {
  return roles.some((role) => allowed.includes(role));
}

export function canManagePartners(roles: Roles): boolean {
  return hasAny(roles, ["founder", "operations"]);
}

export function canManageFinance(roles: Roles): boolean {
  return hasAny(roles, ["founder", "finance"]);
}

export function canManageTravelOps(roles: Roles): boolean {
  return hasAny(roles, ["founder", "operations"]);
}

export function canManageCampaigns(roles: Roles): boolean {
  return hasAny(roles, ["founder", "operations", "content"]);
}

export function canViewPartnerAudit(roles: Roles): boolean {
  return hasAny(roles, ["founder", "operations", "finance"]);
}
