import assert from "node:assert/strict";
import { describe, it, beforeEach, afterEach } from "node:test";
import type { AdminSession } from "@/lib/admin/admin-auth";
import {
  canManageCampaigns,
  canManageFinance,
  canManagePartners,
  canManageTravelOps,
  canViewPartnerAudit,
  getPartnerStaffRoles,
  getPartnerStaffRolesForAdminSession,
  type PartnerStaffRole,
} from "@/lib/partner/partner-roles";

/** Mirrors getPartnerAdminCapabilities without importing Next.js-bound auth modules. */
function capabilities(roles: readonly PartnerStaffRole[]) {
  return {
    partners: canManagePartners(roles),
    finance: canManageFinance(roles),
    travel: canManageTravelOps(roles),
    campaigns: canManageCampaigns(roles),
    audit: canViewPartnerAudit(roles),
    exceptions: canManagePartners(roles) || canManageFinance(roles),
  };
}

const ROLE_ENV_KEYS = [
  "PARTNER_FOUNDER_EMAILS",
  "PARTNER_OPERATIONS_EMAILS",
  "PARTNER_FINANCE_EMAILS",
  "PARTNER_CONTENT_EMAILS",
  "ADMIN_ALLOWED_EMAILS",
] as const;

describe("partner staff roles", () => {
  const previous: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ROLE_ENV_KEYS) {
      previous[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ROLE_ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  it("PIN owner sessions receive founder + operations (finance via founder)", () => {
    const session: AdminSession = { email: "Owner Access", mode: "pin" };
    const roles = getPartnerStaffRolesForAdminSession(session);
    assert.deepEqual([...roles].sort(), ["founder", "operations"]);
    assert.equal(canManagePartners(roles), true);
    assert.equal(canManageFinance(roles), true);
    assert.equal(canManageTravelOps(roles), true);
    assert.equal(canManageCampaigns(roles), true);
    assert.equal(canViewPartnerAudit(roles), true);
    assert.deepEqual(capabilities(roles), {
      partners: true,
      finance: true,
      travel: true,
      campaigns: true,
      audit: true,
      exceptions: true,
    });
  });

  it("content-only staff may manage campaigns but not partners, finance, or travel", () => {
    process.env.PARTNER_CONTENT_EMAILS = "content-only@ivarahous.test";
    const roles = getPartnerStaffRoles("content-only@ivarahous.test");
    assert.deepEqual(roles, ["content"]);
    assert.equal(canManageCampaigns(roles), true);
    assert.equal(canManagePartners(roles), false);
    assert.equal(canManageFinance(roles), false);
    assert.equal(canManageTravelOps(roles), false);
    assert.equal(canViewPartnerAudit(roles), false);
    const caps = capabilities(roles);
    assert.equal(caps.campaigns, true);
    assert.equal(caps.partners, false);
    assert.equal(caps.finance, false);
    assert.equal(caps.travel, false);
    assert.equal(caps.audit, false);
    assert.equal(caps.exceptions, false);
  });

  it("finance-only staff may see commissions/payouts/audit/exceptions but not invitations or travel", () => {
    process.env.PARTNER_FINANCE_EMAILS = "finance-only@ivarahous.test";
    const roles = getPartnerStaffRoles("finance-only@ivarahous.test");
    assert.deepEqual(roles, ["finance"]);
    assert.equal(canManageFinance(roles), true);
    assert.equal(canViewPartnerAudit(roles), true);
    assert.equal(canManagePartners(roles), false);
    assert.equal(canManageTravelOps(roles), false);
    assert.equal(canManageCampaigns(roles), false);
    const caps = capabilities(roles);
    assert.equal(caps.finance, true);
    assert.equal(caps.audit, true);
    assert.equal(caps.exceptions, true);
    assert.equal(caps.partners, false);
    assert.equal(caps.travel, false);
    assert.equal(caps.campaigns, false);
  });

  it("operations-only staff may manage partners/travel/campaigns/audit but not finance alone", () => {
    process.env.PARTNER_OPERATIONS_EMAILS = "ops-only@ivarahous.test";
    const roles = getPartnerStaffRoles("ops-only@ivarahous.test");
    assert.deepEqual(roles, ["operations"]);
    assert.equal(canManagePartners(roles), true);
    assert.equal(canManageTravelOps(roles), true);
    assert.equal(canManageCampaigns(roles), true);
    assert.equal(canViewPartnerAudit(roles), true);
    assert.equal(canManageFinance(roles), false);
    const caps = capabilities(roles);
    assert.equal(caps.partners, true);
    assert.equal(caps.travel, true);
    assert.equal(caps.campaigns, true);
    assert.equal(caps.audit, true);
    assert.equal(caps.exceptions, true);
    assert.equal(caps.finance, false);
  });

  it("unknown emails get no partner staff roles", () => {
    assert.deepEqual(getPartnerStaffRoles("stranger@example.com"), []);
  });
});
