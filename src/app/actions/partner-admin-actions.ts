"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ROUTES } from "@/lib/constants";
import { approveEligibleCommissions } from "@/lib/partner/commission-service";
import { authorizePartnerStaff, type PartnerStaffCheck } from "@/lib/partner/partner-admin-auth";
import {
  OPPORTUNITY_STATUSES,
  TRAVEL_STATUSES,
  applyCommissionAdminAction,
  cancelDraftPayoutBatch,
  createDraftPayoutBatch,
  getExceptionKind,
  getOpportunityStatus,
  isFinanceException,
  revokeInvitation,
  updateException,
  updateOpportunity,
  updateTravelIntro,
  type AdminOpportunityStatus,
  type CommissionAdminAction,
  type TravelStatus,
} from "@/lib/partner/partner-admin-repository";
import { writeAuditEvent } from "@/lib/partner/partner-audit";
import {
  isPartnerCampaignCommissionsEnabled,
  getPartnerPayoutStatusLabel,
} from "@/lib/partner/partner-config";
import {
  PartnerError,
  createInvitation,
  getPartnerById,
  getPartnerByReferralCode,
  setAccountStatus,
  setPayoutEligible,
  setSalesEligible,
} from "@/lib/partner/partner-repository";
import { getPayoutAdapter } from "@/lib/partner/payout-adapter";
import {
  restoreFailedPayoutsToPayable,
  runLabeledTestPayoutPreview,
} from "@/lib/partner/payout-simulation";
import {
  canManageCampaigns,
  canManageFinance,
  canManagePartners,
  canManageTravelOps,
} from "@/lib/partner/partner-roles";

export type PartnerAdminActionResult =
  | { ok: true; message: string; detail?: string }
  | { ok: false; error: string };

const GENERIC_ERROR = "Something went wrong. Please try again.";
const UUID = z.string().uuid("Invalid record id.");

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function text(formData: FormData, key: string, max = 2000): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalText(formData: FormData, key: string, max = 2000): string | null {
  return text(formData, key, max) || null;
}

/** "1,234.50" or "$1234.5" -> cents. Empty -> null. Invalid -> throws a user-facing error. */
class InputError extends Error {}

function parseMoneyToCents(formData: FormData, key: string, label: string): number | null {
  const raw = text(formData, key, 30).replace(/[$,\s]/g, "");
  if (!raw) return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(raw)) {
    throw new InputError(`${label} must be a positive dollar amount like 1250.00.`);
  }
  return Math.round(Number(raw) * 100);
}

function describeError(error: unknown): string {
  if (error instanceof InputError) return error.message;
  if (error instanceof PartnerError && error.code !== "database_error") return error.message;
  console.error("[partner-admin-actions]", error);
  return GENERIC_ERROR;
}

async function guard(check: PartnerStaffCheck) {
  return authorizePartnerStaff(check);
}

function refresh(...paths: string[]) {
  for (const path of paths) revalidatePath(path);
}

// ---------------------------------------------------------------------------
// Invitations (founder / operations)
// ---------------------------------------------------------------------------

const createInvitationSchema = z.object({
  email: z.string().email("Enter a valid email or leave it blank.").max(254).or(z.literal("")),
  note: z.string().max(500),
  expiresInDays: z.coerce.number().int().min(1).max(365),
  sponsorReferralCode: z.string().max(40),
});

export async function createInvitationAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManagePartners);
  if (!auth.ok) return fail(auth.error);
  const { actor } = auth.access;

  const parsed = createInvitationSchema.safeParse({
    email: text(formData, "email", 254),
    note: text(formData, "note", 500),
    expiresInDays: text(formData, "expiresInDays", 4) || "30",
    sponsorReferralCode: text(formData, "sponsorReferralCode", 40),
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");

  try {
    let sponsorPartnerId: string | null = null;
    if (parsed.data.sponsorReferralCode) {
      const sponsor = await getPartnerByReferralCode(parsed.data.sponsorReferralCode);
      if (!sponsor) return fail("No partner has that referral code.");
      sponsorPartnerId = sponsor.id;
    }

    // createInvitation writes the `invitation.created` audit event with the actor.
    const invitation = await createInvitation({
      email: parsed.data.email || null,
      sponsorPartnerId,
      note: parsed.data.note || null,
      invitedByUserId: actor.userId ?? "admin-pin-owner",
      invitedByEmail: actor.email,
      expiresInDays: parsed.data.expiresInDays,
    });

    refresh(ROUTES.adminPartnersInvitations, ROUTES.adminPartners);
    return {
      ok: true,
      message: "Invitation created. Share this code privately with the invitee:",
      detail: invitation.code,
    };
  } catch (error) {
    return fail(describeError(error));
  }
}

export async function revokeInvitationAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManagePartners);
  if (!auth.ok) return fail(auth.error);
  const { actor } = auth.access;

  const id = UUID.safeParse(text(formData, "invitationId", 64));
  if (!id.success) return fail(id.error.issues[0].message);

  try {
    const result = await revokeInvitation(id.data);
    await writeAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: result.revoked ? "invitation.revoked" : "invitation.revoke_noop",
      entityType: "partner_invitation",
      entityId: id.data,
      metadata: { previousStatus: result.previousStatus },
    });
    refresh(ROUTES.adminPartnersInvitations);
    return result.revoked
      ? { ok: true, message: "Invitation revoked." }
      : fail(`Only pending invitations can be revoked (this one is ${result.previousStatus}).`);
  } catch (error) {
    return fail(describeError(error));
  }
}

// ---------------------------------------------------------------------------
// Partner status (founder / operations; payout eligibility needs finance)
// ---------------------------------------------------------------------------

const partnerIntentSchema = z.enum([
  "restrict",
  "close",
  "reinstate",
  "sales_eligible_on",
  "sales_eligible_off",
  "payout_eligible_on",
  "payout_eligible_off",
]);

export async function updatePartnerStatusAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManagePartners);
  if (!auth.ok) return fail(auth.error);
  const { actor, roles } = auth.access;

  const partnerId = UUID.safeParse(text(formData, "partnerId", 64));
  const intent = partnerIntentSchema.safeParse(text(formData, "intent", 40));
  if (!partnerId.success || !intent.success) return fail("Choose a valid partner action.");
  const reason = optionalText(formData, "reason", 500);

  if (
    (intent.data === "payout_eligible_on" || intent.data === "payout_eligible_off") &&
    !canManageFinance(roles)
  ) {
    return fail("Only finance or founder staff can change payout eligibility.");
  }

  try {
    const partner = await getPartnerById(partnerId.data);
    if (!partner) return fail("Partner not found.");
    // Every setter below writes its own partner.* audit event including this actor.
    const options = { actor: { userId: actor.userId, email: actor.email } };

    switch (intent.data) {
      case "restrict":
        if (!reason) return fail("A reason is required to restrict a partner.");
        await setAccountStatus(partner.id, "restricted", { ...options, reason });
        break;
      case "close":
        await setAccountStatus(partner.id, "closed", { ...options, reason });
        break;
      case "reinstate": {
        if (!["restricted", "closed", "dormant"].includes(partner.accountStatus)) {
          return fail("Only restricted, closed, or dormant partners can be reinstated.");
        }
        const next = partner.payoutEligible
          ? "payout_ready"
          : partner.salesEligible
            ? "qualified"
            : partner.onboardingStep > 0
              ? "onboarding"
              : "registered";
        await setAccountStatus(partner.id, next, { ...options, reason });
        break;
      }
      case "sales_eligible_on":
        await setSalesEligible(partner.id, true, options);
        break;
      case "sales_eligible_off":
        await setSalesEligible(partner.id, false, options);
        break;
      case "payout_eligible_on":
        await setPayoutEligible(partner.id, true, options);
        break;
      case "payout_eligible_off":
        await setPayoutEligible(partner.id, false, options);
        break;
    }

    refresh(ROUTES.adminPartners);
    return { ok: true, message: "Partner updated." };
  } catch (error) {
    return fail(describeError(error));
  }
}

// ---------------------------------------------------------------------------
// Commissions (finance)
// ---------------------------------------------------------------------------

async function runCommissionAction(
  formData: FormData,
  action: CommissionAdminAction
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageFinance);
  if (!auth.ok) return fail(auth.error);
  const { actor } = auth.access;

  const id = UUID.safeParse(text(formData, "allocationId", 64));
  if (!id.success) return fail(id.error.issues[0].message);
  const reason = optionalText(formData, "reason", 500);

  try {
    const result = await applyCommissionAdminAction({
      allocationId: id.data,
      action,
      reason,
    });

    await writeAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: result.ok ? `commission.admin_${action}` : `commission.admin_${action}_rejected`,
      entityType: "commission_allocation",
      entityId: id.data,
      metadata: result.ok
        ? { from: result.from, to: result.to, partnerId: result.partnerId, reason }
        : { reason: result.reason },
    });

    refresh(ROUTES.adminPartnersCommissions, ROUTES.adminPartners);
    return result.ok
      ? { ok: true, message: `Commission ${result.from} → ${result.to}.` }
      : fail(result.reason);
  } catch (error) {
    return fail(describeError(error));
  }
}

export async function approveCommissionAction(formData: FormData) {
  return runCommissionAction(formData, "approve");
}

export async function holdCommissionAction(formData: FormData) {
  return runCommissionAction(formData, "hold");
}

export async function releaseCommissionAction(formData: FormData) {
  return runCommissionAction(formData, "release");
}

/** Same logic as the approve-commissions cron job; idempotent and hold-window aware. */
export async function approveEligibleCommissionsAction(): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageFinance);
  if (!auth.ok) return fail(auth.error);
  const { actor } = auth.access;

  try {
    const result = await approveEligibleCommissions();
    await writeAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "commission.admin_approve_eligible",
      entityType: "commission_allocation",
      metadata: { approvedCount: result.approvedCount },
    });
    refresh(ROUTES.adminPartnersCommissions, ROUTES.adminPartners);
    return {
      ok: true,
      message:
        result.approvedCount > 0
          ? `Approved ${result.approvedCount} commission(s) past the hold window.`
          : "No pending commissions are past the hold window.",
    };
  } catch (error) {
    return fail(describeError(error));
  }
}

// ---------------------------------------------------------------------------
// Payouts (finance). Draft only: nothing here ever moves money.
// ---------------------------------------------------------------------------

export async function createDraftPayoutBatchAction(): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageFinance);
  if (!auth.ok) return fail(auth.error);
  const { actor } = auth.access;

  try {
    const adapter = getPayoutAdapter();
    const result = await createDraftPayoutBatch({ provider: adapter.id });

    await writeAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: result.ok ? "payout.draft_created" : "payout.draft_rejected",
      entityType: "payout_batch",
      entityId: result.ok ? result.batchId : null,
      metadata: result.ok
        ? {
            itemCount: result.itemCount,
            totalCents: result.totalCents,
            skippedBelowMinimum: result.skippedBelowMinimum,
            skippedIneligible: result.skippedIneligible,
            provider: adapter.id,
          }
        : { reason: result.reason },
    });

    refresh(ROUTES.adminPartnersPayouts);
    return result.ok
      ? {
          ok: true,
          message: `Draft batch created with ${result.itemCount} partner(s). No money was sent.`,
        }
      : fail(result.reason);
  } catch (error) {
    return fail(describeError(error));
  }
}

export async function cancelDraftPayoutBatchAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageFinance);
  if (!auth.ok) return fail(auth.error);
  const { actor } = auth.access;

  const id = UUID.safeParse(text(formData, "batchId", 64));
  if (!id.success) return fail(id.error.issues[0].message);

  try {
    const result = await cancelDraftPayoutBatch(id.data);
    await writeAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: result.cancelled ? "payout.draft_cancelled" : "payout.cancel_noop",
      entityType: "payout_batch",
      entityId: id.data,
      metadata: { status: result.status },
    });
    refresh(ROUTES.adminPartnersPayouts);
    return result.cancelled
      ? { ok: true, message: "Draft batch cancelled." }
      : fail("Only draft batches can be cancelled.");
  } catch (error) {
    return fail(describeError(error));
  }
}

/**
 * Live send is refused whenever the payout adapter is disabled. Even with an enabled adapter
 * this build does not transmit real money from the admin UI: that requires provider/legal sign-off
 * and a reviewed provider integration, so the refusal is audited either way.
 */
export async function sendPayoutBatchAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageFinance);
  if (!auth.ok) return fail(auth.error);
  const { actor } = auth.access;

  const id = UUID.safeParse(text(formData, "batchId", 64));
  if (!id.success) return fail(id.error.issues[0].message);

  const adapter = getPayoutAdapter();
  const reason = adapter.id === "disabled" ? "payouts_disabled" : "live_send_not_implemented";

  await writeAuditEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "payout.send_refused",
    entityType: "payout_batch",
    entityId: id.data,
    metadata: { reason, adapter: adapter.id },
  });

  return fail(
    reason === "payouts_disabled"
      ? `Live send refused: ${getPartnerPayoutStatusLabel()}`
      : "Live send is not available from the admin UI. Batches stay in draft until a reviewed provider integration is approved."
  );
}

export async function runTestMoneyPayoutPreviewAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageFinance);
  if (!auth.ok) return fail(auth.error);

  const phase = text(formData, "phase", 20) === "complete" ? "complete" : "fail";
  try {
    const result = await runLabeledTestPayoutPreview(phase);
    refresh(ROUTES.adminPartnersPayouts, ROUTES.adminPartnersCommissions);
    return {
      ok: true,
      message: result.message,
      detail: result.batchId
        ? `${result.partnerCount} test partner(s), ${result.totalCents} cents. Test money only.`
        : undefined,
    };
  } catch (error) {
    return fail(describeError(error));
  }
}

export async function restoreFailedPayoutsAction(): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageFinance);
  if (!auth.ok) return fail(auth.error);
  try {
    const result = await restoreFailedPayoutsToPayable();
    refresh(ROUTES.adminPartnersPayouts, ROUTES.adminPartnersCommissions);
    return {
      ok: true,
      message:
        result.restoredCount > 0
          ? `Restored ${result.restoredCount} failed payout item(s) to payable.`
          : "No failed payout items needed recovery.",
    };
  } catch (error) {
    return fail(describeError(error));
  }
}

// ---------------------------------------------------------------------------
// Travel introductions (operations / founder). Manual reconciliation only.
// ---------------------------------------------------------------------------

const travelStatusSchema = z.enum(TRAVEL_STATUSES);

export async function updateTravelIntroAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageTravelOps);
  if (!auth.ok) return fail(auth.error);
  const { actor } = auth.access;

  const id = UUID.safeParse(text(formData, "travelId", 64));
  const status = travelStatusSchema.safeParse(text(formData, "status", 40));
  if (!id.success || !status.success) return fail("Choose a valid travel introduction status.");

  try {
    const receivedCommissionCents = parseMoneyToCents(
      formData,
      "receivedCommission",
      "Received commission"
    );
    const bookingReference = optionalText(formData, "bookingReference", 120);
    const supplierReference = optionalText(formData, "supplierReference", 120);

    if (status.data === "commission_received" && !receivedCommissionCents) {
      return fail("Enter the commission actually received before marking commission received.");
    }
    if (
      (status.data === "confirmed" || status.data === "travelled") &&
      !bookingReference &&
      !supplierReference
    ) {
      return fail("Add a booking or supplier reference before confirming a trip.");
    }

    const result = await updateTravelIntro({
      id: id.data,
      status: status.data as TravelStatus,
      supplierReference,
      bookingReference,
      receivedCommissionCents,
      staffNotes: optionalText(formData, "staffNotes", 3000),
    });

    await writeAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "travel_introduction.admin_updated",
      entityType: "partner_travel_introduction",
      entityId: id.data,
      metadata: {
        partnerId: result.partnerId,
        fromStatus: result.previousStatus,
        toStatus: status.data,
        changedFields: result.changedFields,
        receivedCommissionCents,
        manualReconciliation: true,
      },
    });

    refresh(ROUTES.adminPartnersTravel, ROUTES.adminPartners);
    return { ok: true, message: "Travel introduction updated." };
  } catch (error) {
    return fail(describeError(error));
  }
}

// ---------------------------------------------------------------------------
// Opportunities (operations / founder / content; money fields gated further)
// ---------------------------------------------------------------------------

const opportunityStatusSchema = z.enum(OPPORTUNITY_STATUSES);
const duplicateResolutionSchema = z.enum(["keep", "not_duplicate", "confirm_duplicate"]);

export async function updateOpportunityAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard(canManageCampaigns);
  if (!auth.ok) return fail(auth.error);
  const { actor, roles } = auth.access;

  const id = UUID.safeParse(text(formData, "opportunityId", 64));
  const status = opportunityStatusSchema.safeParse(text(formData, "status", 40));
  const resolution = duplicateResolutionSchema.safeParse(text(formData, "duplicateResolution", 40) || "keep");
  if (!id.success || !status.success || !resolution.success) {
    return fail("Choose a valid opportunity status.");
  }

  try {
    const agencyFeeCents = parseMoneyToCents(formData, "agencyFee", "Agency fee");
    const creatorFeesCents = parseMoneyToCents(formData, "creatorFees", "Creator fees");
    const productionCostsCents = parseMoneyToCents(formData, "productionCosts", "Production costs");
    const adSpendCents = parseMoneyToCents(formData, "adSpend", "Ad spend");
    const passThroughCents = parseMoneyToCents(formData, "passThrough", "Pass-through");

    // Partner commission amounts are finance-controlled and only editable when campaign
    // commissions are switched on; otherwise the stored value is left untouched.
    const mayEditCommission = canManageFinance(roles) && isPartnerCampaignCommissionsEnabled();
    const partnerCommissionCents = mayEditCommission
      ? parseMoneyToCents(formData, "partnerCommission", "Partner commission")
      : undefined;

    if (status.data === "commission_settled" && !canManageFinance(roles)) {
      return fail("Only finance or founder staff can mark a commission settled.");
    }

    const current = await getOpportunityStatus(id.data);
    if (!current) return fail("Opportunity not found.");

    let nextStatus: AdminOpportunityStatus = status.data;
    let duplicateOfId: "keep" | "clear" = "keep";
    if (resolution.data === "not_duplicate") {
      duplicateOfId = "clear";
      if (nextStatus === "duplicate_review") nextStatus = "registered";
    } else if (resolution.data === "confirm_duplicate" && nextStatus === "duplicate_review") {
      // The earlier registration keeps ownership; this one is closed out.
      nextStatus = "closed_lost";
    }

    const paidStages: AdminOpportunityStatus[] = [
      "client_paid",
      "creator_confirmed",
      "in_delivery",
      "completed",
      "commission_settled",
    ];
    if (paidStages.includes(nextStatus) && !agencyFeeCents) {
      return fail("Record the agency fee before moving an opportunity to a paid or delivery stage.");
    }

    const result = await updateOpportunity({
      id: id.data,
      status: nextStatus,
      agencyFeeCents,
      partnerCommissionCents,
      creatorFeesCents,
      productionCostsCents,
      adSpendCents,
      passThroughCents,
      staffNotes: optionalText(formData, "staffNotes", 3000),
      duplicateOfId,
    });

    await writeAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "opportunity.admin_updated",
      entityType: "partner_opportunity",
      entityId: id.data,
      metadata: {
        partnerId: result.partnerId,
        fromStatus: result.previousStatus,
        toStatus: nextStatus,
        duplicateResolution: resolution.data,
        changedFields: result.changedFields,
        agencyFeeCents,
      },
    });

    refresh(ROUTES.adminPartnersOpportunities, ROUTES.adminPartners);
    return { ok: true, message: "Opportunity updated." };
  } catch (error) {
    return fail(describeError(error));
  }
}

// ---------------------------------------------------------------------------
// Exceptions
// ---------------------------------------------------------------------------

const exceptionStatusSchema = z.enum(["in_review", "resolved", "dismissed"]);

export async function resolveExceptionAction(
  formData: FormData
): Promise<PartnerAdminActionResult> {
  const auth = await guard((roles) => canManagePartners(roles) || canManageFinance(roles));
  if (!auth.ok) return fail(auth.error);
  const { actor, roles } = auth.access;

  const id = UUID.safeParse(text(formData, "exceptionId", 64));
  const status = exceptionStatusSchema.safeParse(text(formData, "status", 40));
  if (!id.success || !status.success) return fail("Choose a valid exception status.");
  const notes = optionalText(formData, "resolutionNotes", 2000);

  if (status.data !== "in_review" && !notes) {
    return fail("Resolution notes are required to resolve or dismiss an exception.");
  }

  try {
    const exception = await getExceptionKind(id.data);
    if (!exception) return fail("Exception not found.");

    const financial = isFinanceException(exception.kind);
    if (financial ? !canManageFinance(roles) : !canManagePartners(roles)) {
      return fail(
        financial
          ? "Money-related exceptions need finance or founder access."
          : "This exception needs operations or founder access."
      );
    }

    const result = await updateException({
      id: id.data,
      status: status.data,
      resolutionNotes: notes,
    });

    await writeAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: result.updated ? `exception.${status.data}` : "exception.update_noop",
      entityType: "partner_exception",
      entityId: id.data,
      metadata: { kind: exception.kind, fromStatus: exception.status, partnerId: exception.partnerId },
    });

    refresh(ROUTES.adminPartnersExceptions, ROUTES.adminPartners);
    return result.updated
      ? { ok: true, message: "Exception updated." }
      : fail("This exception was already resolved or dismissed.");
  } catch (error) {
    return fail(describeError(error));
  }
}
