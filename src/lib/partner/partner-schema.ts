import type {
  CommissionRole,
  CommissionStatus,
  PartnerAccountStatus,
  PartnerCommissionAllocation,
  PartnerCompensationPlan,
  PartnerLink,
  PartnerLinkType,
  PartnerOffer,
  PartnerOfferKind,
  PartnerRecord,
} from "@/lib/partner/partner-types";

export type PartnerRow = {
  id: string;
  user_id: string;
  email: string;
  full_name: string | null;
  preferred_language: string | null;
  timezone: string | null;
  country_code: string | null;
  marketing_channels: string[] | null;
  intended_activities: string[] | null;
  referral_code: string;
  username?: string | null;
  sponsor_partner_id: string | null;
  invitation_id: string | null;
  account_status: PartnerAccountStatus;
  sales_eligible: boolean;
  payout_eligible: boolean;
  onboarding_step: number | null;
  onboarding_state: Record<string, unknown> | null;
  knowledge_check_passed_at: string | null;
  terms_version_accepted: string | null;
  terms_accepted_at: string | null;
  privacy_version_accepted: string | null;
  privacy_accepted_at: string | null;
  marketing_rules_version_accepted: string | null;
  marketing_rules_accepted_at: string | null;
  last_meaningful_activity_at: string | null;
  dormant_at: string | null;
  restricted_reason: string | null;
  payout_provider: string | null;
  payout_provider_account_ref: string | null;
  payout_verification_status: string | null;
  is_test_account: boolean;
  created_at: string;
  updated_at: string;
};

export type PartnerOfferRow = {
  id: string;
  slug: string;
  kind: PartnerOfferKind;
  title: string;
  short_description: string;
  deliverables: string | null;
  price_label: string;
  price_cents: number | null;
  currency: string;
  approved_claims: string | null;
  restrictions: string | null;
  refund_notes: string | null;
  resources_json: unknown[] | null;
  compensation_plan_id: string | null;
  is_active: boolean;
  commissions_enabled: boolean;
  sort_order: number;
};

export type PartnerLinkRow = {
  id: string;
  partner_id: string;
  offer_id: string | null;
  link_type: PartnerLinkType;
  code: string;
  label: string;
  destination_path: string;
  is_active: boolean;
  click_count: number | null;
};

export type PartnerCompensationPlanRow = {
  id: string;
  slug: string;
  name: string;
  version: number;
  status: string;
  currency: string;
  direct_bps: number;
  sponsor_l1_bps: number;
  sponsor_l2_bps: number;
  max_allocation_bps: number;
  exclude_self_purchases: boolean;
  referral_window_days: number;
  notes: string | null;
};

export type PartnerCommissionAllocationRow = {
  id: string;
  purchase_id: string;
  partner_id: string;
  role: CommissionRole;
  amount_cents: number;
  currency: string;
  bps: number;
  base_amount_cents: number;
  status: CommissionStatus;
  compensation_plan_id: string | null;
  compensation_plan_version: number | null;
  ledger_entry_group_id: string | null;
  hold_reason: string | null;
  approved_at: string | null;
  payable_at: string | null;
  paid_at: string | null;
  reversed_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

export type PartnerInvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export type PartnerInvitationRow = {
  id: string;
  code: string;
  email: string | null;
  invited_by_user_id: string | null;
  sponsor_partner_id: string | null;
  status: PartnerInvitationStatus;
  note: string | null;
  expires_at: string | null;
  accepted_at: string | null;
  accepted_by_user_id: string | null;
  created_at: string;
};

export type PartnerInvitationRecord = {
  id: string;
  code: string;
  email: string | null;
  invitedByUserId: string | null;
  sponsorPartnerId: string | null;
  status: PartnerInvitationStatus;
  note: string | null;
  expiresAt: string | null;
  acceptedAt: string | null;
  acceptedByUserId: string | null;
  createdAt: string;
};

export function mapPartnerRow(row: PartnerRow): PartnerRecord {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    fullName: row.full_name ?? "",
    preferredLanguage: row.preferred_language ?? "en",
    timezone: row.timezone ?? "America/New_York",
    countryCode: row.country_code,
    marketingChannels: row.marketing_channels ?? [],
    intendedActivities: row.intended_activities ?? [],
    referralCode: row.referral_code,
    username: row.username ?? null,
    sponsorPartnerId: row.sponsor_partner_id,
    invitationId: row.invitation_id,
    accountStatus: row.account_status,
    salesEligible: row.sales_eligible,
    payoutEligible: row.payout_eligible,
    onboardingStep: row.onboarding_step ?? 0,
    onboardingState: row.onboarding_state ?? {},
    knowledgeCheckPassedAt: row.knowledge_check_passed_at,
    termsVersionAccepted: row.terms_version_accepted,
    termsAcceptedAt: row.terms_accepted_at,
    privacyVersionAccepted: row.privacy_version_accepted,
    privacyAcceptedAt: row.privacy_accepted_at,
    marketingRulesVersionAccepted: row.marketing_rules_version_accepted,
    marketingRulesAcceptedAt: row.marketing_rules_accepted_at,
    lastMeaningfulActivityAt: row.last_meaningful_activity_at,
    dormantAt: row.dormant_at,
    restrictedReason: row.restricted_reason,
    payoutProvider: row.payout_provider,
    payoutProviderAccountRef: row.payout_provider_account_ref,
    payoutVerificationStatus: row.payout_verification_status ?? "not_started",
    isTestAccount: row.is_test_account,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPartnerOfferRow(row: PartnerOfferRow): PartnerOffer {
  return {
    id: row.id,
    slug: row.slug,
    kind: row.kind,
    title: row.title,
    shortDescription: row.short_description,
    deliverables: row.deliverables ?? "",
    priceLabel: row.price_label,
    priceCents: row.price_cents,
    currency: row.currency,
    approvedClaims: row.approved_claims ?? "",
    restrictions: row.restrictions ?? "",
    refundNotes: row.refund_notes ?? "",
    resourcesJson: row.resources_json ?? [],
    compensationPlanId: row.compensation_plan_id,
    isActive: row.is_active,
    commissionsEnabled: row.commissions_enabled,
    sortOrder: row.sort_order,
  };
}

export function mapPartnerLinkRow(row: PartnerLinkRow): PartnerLink {
  return {
    id: row.id,
    partnerId: row.partner_id,
    offerId: row.offer_id,
    linkType: row.link_type,
    code: row.code,
    label: row.label,
    destinationPath: row.destination_path,
    isActive: row.is_active,
    clickCount: row.click_count ?? 0,
  };
}

export function mapPartnerCompensationPlanRow(
  row: PartnerCompensationPlanRow
): PartnerCompensationPlan {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    version: row.version,
    status: row.status,
    currency: row.currency,
    directBps: row.direct_bps,
    sponsorL1Bps: row.sponsor_l1_bps,
    sponsorL2Bps: row.sponsor_l2_bps,
    maxAllocationBps: row.max_allocation_bps,
    excludeSelfPurchases: row.exclude_self_purchases,
    referralWindowDays: row.referral_window_days,
    notes: row.notes,
  };
}

export function mapPartnerCommissionAllocationRow(
  row: PartnerCommissionAllocationRow
): PartnerCommissionAllocation {
  return {
    id: row.id,
    purchaseId: row.purchase_id,
    partnerId: row.partner_id,
    role: row.role,
    amountCents: row.amount_cents,
    currency: row.currency,
    bps: row.bps,
    baseAmountCents: row.base_amount_cents,
    status: row.status,
    compensationPlanId: row.compensation_plan_id,
    compensationPlanVersion: row.compensation_plan_version,
    holdReason: row.hold_reason,
    approvedAt: row.approved_at,
    payableAt: row.payable_at,
    paidAt: row.paid_at,
    reversedAt: row.reversed_at,
    createdAt: row.created_at,
  };
}

export function mapPartnerInvitationRow(row: PartnerInvitationRow): PartnerInvitationRecord {
  return {
    id: row.id,
    code: row.code,
    email: row.email,
    invitedByUserId: row.invited_by_user_id,
    sponsorPartnerId: row.sponsor_partner_id,
    status: row.status,
    note: row.note,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    acceptedByUserId: row.accepted_by_user_id,
    createdAt: row.created_at,
  };
}
