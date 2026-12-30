export type PartnerAccountStatus =
  | "registered"
  | "onboarding"
  | "qualified"
  | "payout_ready"
  | "dormant"
  | "restricted"
  | "closed";

export type PartnerOfferKind = "digital_product" | "travel_introduction" | "hospitality_campaign";

export type PartnerLinkType =
  | "product_purchase"
  | "travel_inquiry"
  | "business_opportunity"
  | "partner_invitation";

export type CommissionRole = "direct" | "sponsor_l1" | "sponsor_l2";

export type CommissionStatus =
  | "pending"
  | "approved"
  | "payable"
  | "payout_initiated"
  | "paid"
  | "held"
  | "reversed"
  | "disputed";

export type PartnerRecord = {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  preferredLanguage: string;
  timezone: string;
  countryCode: string | null;
  marketingChannels: string[];
  intendedActivities: string[];
  referralCode: string;
  /** Public handle. Null until chosen. Never used as the internal partner id. */
  username: string | null;
  sponsorPartnerId: string | null;
  invitationId: string | null;
  accountStatus: PartnerAccountStatus;
  salesEligible: boolean;
  payoutEligible: boolean;
  onboardingStep: number;
  onboardingState: Record<string, unknown>;
  knowledgeCheckPassedAt: string | null;
  termsVersionAccepted: string | null;
  termsAcceptedAt: string | null;
  privacyVersionAccepted: string | null;
  privacyAcceptedAt: string | null;
  marketingRulesVersionAccepted: string | null;
  marketingRulesAcceptedAt: string | null;
  lastMeaningfulActivityAt: string | null;
  dormantAt: string | null;
  restrictedReason: string | null;
  payoutProvider: string | null;
  payoutProviderAccountRef: string | null;
  payoutVerificationStatus: string;
  isTestAccount: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PartnerOffer = {
  id: string;
  slug: string;
  kind: PartnerOfferKind;
  title: string;
  shortDescription: string;
  deliverables: string;
  priceLabel: string;
  priceCents: number | null;
  currency: string;
  approvedClaims: string;
  restrictions: string;
  refundNotes: string;
  resourcesJson: unknown[];
  compensationPlanId: string | null;
  isActive: boolean;
  commissionsEnabled: boolean;
  sortOrder: number;
};

export type PartnerCompensationPlan = {
  id: string;
  slug: string;
  name: string;
  version: number;
  status: string;
  currency: string;
  directBps: number;
  sponsorL1Bps: number;
  sponsorL2Bps: number;
  maxAllocationBps: number;
  excludeSelfPurchases: boolean;
  referralWindowDays: number;
  notes: string | null;
};

export type PartnerLink = {
  id: string;
  partnerId: string;
  offerId: string | null;
  linkType: PartnerLinkType;
  code: string;
  label: string;
  destinationPath: string;
  isActive: boolean;
  clickCount: number;
};

export type PartnerCommissionAllocation = {
  id: string;
  purchaseId: string;
  partnerId: string;
  role: CommissionRole;
  amountCents: number;
  currency: string;
  bps: number;
  baseAmountCents: number;
  status: CommissionStatus;
  compensationPlanId: string | null;
  compensationPlanVersion: number | null;
  holdReason: string | null;
  approvedAt: string | null;
  payableAt: string | null;
  paidAt: string | null;
  reversedAt: string | null;
  createdAt: string;
};

export type PartnerEarningsSummary = {
  currency: string;
  directPendingCents: number;
  directApprovedCents: number;
  directPayableCents: number;
  directPaidCents: number;
  sponsorPendingCents: number;
  sponsorApprovedCents: number;
  sponsorPayableCents: number;
  sponsorPaidCents: number;
  heldCents: number;
  reversedCents: number;
  clawbackCents: number;
};

export type NetworkAggregate = {
  directInviteCount: number;
  directQualifiedCount: number;
  secondLevelCount: number;
  directSalesCount: number;
  explanation: string;
};
