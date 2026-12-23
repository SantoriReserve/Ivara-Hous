import { normalizeEmail } from "@/lib/auth/normalize-email";
import { ROUTES } from "@/lib/constants";
import { generateInvitationCode, generateLinkCode, generateReferralCode } from "@/lib/partner/codes";
import { validateUsername } from "@/lib/partner/partner-username";
import { PARTNER_AGREEMENT_VERSIONS, isPartnerInvitationRequired } from "@/lib/partner/partner-config";
import { isRecognizedPartnerLocation } from "@/lib/partner/partner-locations";
import { writeAuditEvent } from "@/lib/partner/partner-audit";
import {
  mapPartnerCommissionAllocationRow,
  mapPartnerCompensationPlanRow,
  mapPartnerInvitationRow,
  mapPartnerLinkRow,
  mapPartnerOfferRow,
  mapPartnerRow,
  type PartnerCommissionAllocationRow,
  type PartnerCompensationPlanRow,
  type PartnerInvitationRecord,
  type PartnerInvitationRow,
  type PartnerLinkRow,
  type PartnerOfferRow,
  type PartnerRow,
} from "@/lib/partner/partner-schema";
import type {
  CommissionStatus,
  NetworkAggregate,
  PartnerAccountStatus,
  PartnerCommissionAllocation,
  PartnerCompensationPlan,
  PartnerEarningsSummary,
  PartnerLink,
  PartnerOffer,
  PartnerRecord,
} from "@/lib/partner/partner-types";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type PartnerErrorCode =
  | "invitation_required"
  | "invitation_invalid"
  | "invitation_expired"
  | "invitation_used"
  | "invitation_email_mismatch"
  | "self_sponsorship"
  | "circular_sponsor"
  | "sponsor_not_found"
  | "sponsor_ineligible"
  | "partner_not_found"
  | "state_not_allowed"
  | "username_taken"
  | "username_invalid"
  | "username_unavailable"
  | "database_error";

export class PartnerError extends Error {
  constructor(
    public readonly code: PartnerErrorCode,
    message: string
  ) {
    super(message);
    this.name = "PartnerError";
  }
}

export type PartnerActor = {
  userId?: string | null;
  email?: string | null;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SPONSOR_DEPTH = 50;
const DEFAULT_INVITATION_EXPIRY_DAYS = 30;

function dbError(context: string, error: { message: string }): never {
  throw new PartnerError("database_error", `${context}: ${error.message}`);
}

function nowIso(): string {
  return new Date().toISOString();
}

function isUniqueViolation(error: { code?: string } | null): boolean {
  return error?.code === "23505";
}

function normalizeInvitationCode(code: string): string {
  return code.trim().toUpperCase();
}

// ---------------------------------------------------------------------------
// Partner lookups
// ---------------------------------------------------------------------------

async function selectPartnerBy(column: string, value: string): Promise<PartnerRecord | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partners")
    .select("*")
    .eq(column, value)
    .limit(1)
    .maybeSingle();

  if (error) {
    dbError("Failed to load partner", error);
  }

  return data ? mapPartnerRow(data as PartnerRow) : null;
}

export async function getPartnerByUserId(userId: string): Promise<PartnerRecord | null> {
  return selectPartnerBy("user_id", userId);
}

export async function getPartnerById(partnerId: string): Promise<PartnerRecord | null> {
  return selectPartnerBy("id", partnerId);
}

export async function getPartnerByReferralCode(code: string): Promise<PartnerRecord | null> {
  return selectPartnerBy("referral_code", code.trim().toUpperCase());
}

export async function getPartnerByEmail(email: string): Promise<PartnerRecord | null> {
  return selectPartnerBy("email", normalizeEmail(email));
}

async function updatePartner(
  partnerId: string,
  patch: Record<string, unknown>
): Promise<PartnerRecord> {
  const { data, error } = await getSupabaseAdmin()
    .from("partners")
    .update({ ...patch, updated_at: nowIso() })
    .eq("id", partnerId)
    .select("*")
    .maybeSingle();

  if (error) {
    dbError("Failed to update partner", error);
  }
  if (!data) {
    throw new PartnerError("partner_not_found", "Partner not found");
  }

  return mapPartnerRow(data as PartnerRow);
}

// ---------------------------------------------------------------------------
// Invitations & sponsorship
// ---------------------------------------------------------------------------

export async function getInvitationByCode(code: string): Promise<PartnerInvitationRecord | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_invitations")
    .select("*")
    .eq("code", normalizeInvitationCode(code))
    .maybeSingle();

  if (error) {
    dbError("Failed to load invitation", error);
  }

  return data ? mapPartnerInvitationRow(data as PartnerInvitationRow) : null;
}

export function getInvitationProblem(
  invitation: PartnerInvitationRecord | null,
  email: string
): PartnerErrorCode | null {
  if (!invitation) {
    return "invitation_invalid";
  }
  if (invitation.status === "accepted") {
    return "invitation_used";
  }
  if (invitation.status === "revoked") {
    return "invitation_invalid";
  }
  if (
    invitation.status === "expired" ||
    (invitation.expiresAt && Date.parse(invitation.expiresAt) <= Date.now())
  ) {
    return "invitation_expired";
  }
  if (invitation.email && normalizeEmail(invitation.email) !== normalizeEmail(email)) {
    return "invitation_email_mismatch";
  }
  return null;
}

/** Atomically claims a pending, unexpired invitation. Returns false if already consumed. */
export async function acceptInvitation(invitationId: string, userId: string): Promise<boolean> {
  const now = nowIso();
  const { data, error } = await getSupabaseAdmin()
    .from("partner_invitations")
    .update({
      status: "accepted",
      accepted_at: now,
      accepted_by_user_id: userId,
      updated_at: now,
    })
    .eq("id", invitationId)
    .eq("status", "pending")
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .select("id");

  if (error) {
    dbError("Failed to accept invitation", error);
  }

  return (data ?? []).length > 0;
}

async function releaseInvitationClaim(invitationId: string, userId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("partner_invitations")
    .update({
      status: "pending",
      accepted_at: null,
      accepted_by_user_id: null,
      updated_at: nowIso(),
    })
    .eq("id", invitationId)
    .eq("accepted_by_user_id", userId);

  if (error) {
    console.error("[partner-repository] Failed to release invitation claim:", error.message);
  }
}

export async function createInvitation(params: {
  email?: string | null;
  sponsorPartnerId?: string | null;
  note?: string | null;
  invitedByUserId: string;
  invitedByEmail?: string | null;
  expiresInDays?: number | null;
}): Promise<PartnerInvitationRecord> {
  if (params.sponsorPartnerId) {
    const sponsor = await getPartnerById(params.sponsorPartnerId);
    if (!sponsor) {
      throw new PartnerError("sponsor_not_found", "Sponsor partner not found");
    }
    if (sponsor.accountStatus === "closed" || sponsor.accountStatus === "restricted") {
      throw new PartnerError("sponsor_ineligible", "Sponsor partner cannot sponsor new partners");
    }
  }

  const expiresInDays =
    params.expiresInDays === undefined ? DEFAULT_INVITATION_EXPIRY_DAYS : params.expiresInDays;
  const expiresAt =
    expiresInDays && expiresInDays > 0
      ? new Date(Date.now() + expiresInDays * 86_400_000).toISOString()
      : null;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data, error } = await getSupabaseAdmin()
      .from("partner_invitations")
      .insert({
        code: generateInvitationCode(),
        email: params.email ? normalizeEmail(params.email) : null,
        // PIN-owner admin sessions have a non-UUID label; store null instead of failing the FK.
        invited_by_user_id: UUID_PATTERN.test(params.invitedByUserId)
          ? params.invitedByUserId
          : null,
        sponsor_partner_id: params.sponsorPartnerId ?? null,
        note: params.note?.trim() || null,
        expires_at: expiresAt,
      })
      .select("*")
      .single();

    if (isUniqueViolation(error)) {
      continue;
    }
    if (error) {
      dbError("Failed to create invitation", error);
    }

    const invitation = mapPartnerInvitationRow(data as PartnerInvitationRow);
    await writeAuditEvent({
      actorUserId: params.invitedByUserId,
      actorEmail: params.invitedByEmail,
      action: "invitation.created",
      entityType: "partner_invitation",
      entityId: invitation.id,
      metadata: {
        sponsorPartnerId: invitation.sponsorPartnerId,
        email: invitation.email,
        expiresAt: invitation.expiresAt,
      },
    });
    return invitation;
  }

  throw new PartnerError("database_error", "Could not generate a unique invitation code");
}

/**
 * Validates a sponsor assignment: no self-sponsorship, no inactive sponsor,
 * and no cycle in the upline chain (when the sponsored partner already exists).
 */
export async function assertValidSponsorAssignment(params: {
  partnerId?: string | null;
  sponsorPartnerId: string;
  userId?: string | null;
  email?: string | null;
}): Promise<PartnerRecord> {
  const sponsor = await getPartnerById(params.sponsorPartnerId);
  if (!sponsor) {
    throw new PartnerError("sponsor_not_found", "Sponsor partner not found");
  }

  const isSelf =
    (params.partnerId && sponsor.id === params.partnerId) ||
    (params.userId && sponsor.userId === params.userId) ||
    (params.email && normalizeEmail(sponsor.email) === normalizeEmail(params.email));
  if (isSelf) {
    throw new PartnerError("self_sponsorship", "A partner cannot sponsor themselves");
  }

  if (sponsor.accountStatus === "closed" || sponsor.accountStatus === "restricted") {
    throw new PartnerError("sponsor_ineligible", "Sponsor partner cannot sponsor new partners");
  }

  if (params.partnerId) {
    const visited = new Set<string>([sponsor.id]);
    let cursor: PartnerRecord = sponsor;

    for (let depth = 0; depth < MAX_SPONSOR_DEPTH && cursor.sponsorPartnerId; depth += 1) {
      if (cursor.sponsorPartnerId === params.partnerId || visited.has(cursor.sponsorPartnerId)) {
        throw new PartnerError("circular_sponsor", "Sponsor assignment would create a cycle");
      }
      visited.add(cursor.sponsorPartnerId);
      const next = await getPartnerById(cursor.sponsorPartnerId);
      if (!next) {
        break;
      }
      cursor = next;
    }
  }

  return sponsor;
}

export async function setPartnerSponsor(
  partnerId: string,
  sponsorPartnerId: string | null,
  actor?: PartnerActor
): Promise<PartnerRecord> {
  const partner = await getPartnerById(partnerId);
  if (!partner) {
    throw new PartnerError("partner_not_found", "Partner not found");
  }

  if (sponsorPartnerId) {
    await assertValidSponsorAssignment({
      partnerId,
      sponsorPartnerId,
      userId: partner.userId,
      email: partner.email,
    });
  }

  const updated = await updatePartner(partnerId, { sponsor_partner_id: sponsorPartnerId });
  await writeAuditEvent({
    actorUserId: actor?.userId,
    actorEmail: actor?.email,
    action: "partner.sponsor_changed",
    entityType: "partner",
    entityId: partnerId,
    metadata: { from: partner.sponsorPartnerId, to: sponsorPartnerId },
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export async function createPartnerFromInvitation(params: {
  userId: string;
  email: string;
  fullName: string;
  invitationCode?: string | null;
  sponsorPartnerId?: string | null;
  isTestAccount?: boolean;
}): Promise<PartnerRecord> {
  const existing = await getPartnerByUserId(params.userId);
  if (existing) {
    return existing;
  }

  const email = normalizeEmail(params.email);
  const invitationCode = params.invitationCode?.trim();

  let invitation: PartnerInvitationRecord | null = null;
  if (invitationCode) {
    invitation = await getInvitationByCode(invitationCode);
    const problem = getInvitationProblem(invitation, email);
    if (problem) {
      throw new PartnerError(problem, `Invitation cannot be used (${problem})`);
    }
  } else if (isPartnerInvitationRequired()) {
    throw new PartnerError("invitation_required", "A partner invitation is required");
  }

  let sponsorPartnerId: string | null = null;
  const candidateSponsorId = invitation?.sponsorPartnerId ?? params.sponsorPartnerId ?? null;
  if (candidateSponsorId) {
    try {
      const sponsor = await assertValidSponsorAssignment({
        sponsorPartnerId: candidateSponsorId,
        userId: params.userId,
        email,
      });
      sponsorPartnerId = sponsor.id;
    } catch (error) {
      if (error instanceof PartnerError && error.code === "self_sponsorship") {
        throw error;
      }
      if (!(error instanceof PartnerError)) {
        throw error;
      }
      await writeAuditEvent({
        actorUserId: params.userId,
        actorEmail: email,
        action: "partner.sponsor_dropped",
        entityType: invitation ? "partner_invitation" : "partner",
        entityId: invitation?.id ?? params.userId,
        metadata: { reason: error.code, sponsorPartnerId: candidateSponsorId },
      });
    }
  }

  if (invitation) {
    const claimed = await acceptInvitation(invitation.id, params.userId);
    if (!claimed) {
      throw new PartnerError("invitation_used", "Invitation was already used");
    }
  }

  let partner: PartnerRecord | null = null;
  try {
    for (let attempt = 0; attempt < 5 && !partner; attempt += 1) {
      const { data, error } = await getSupabaseAdmin()
        .from("partners")
        .insert({
          user_id: params.userId,
          email,
          full_name: params.fullName.trim(),
          referral_code: generateReferralCode(),
          sponsor_partner_id: sponsorPartnerId,
          invitation_id: invitation?.id ?? null,
          is_test_account: params.isTestAccount ?? false,
          last_meaningful_activity_at: nowIso(),
        })
        .select("*")
        .single();

      if (isUniqueViolation(error)) {
        const raced = await getPartnerByUserId(params.userId);
        if (raced) {
          partner = raced;
        }
        continue;
      }
      if (error) {
        dbError("Failed to create partner", error);
      }

      partner = mapPartnerRow(data as PartnerRow);
    }

    if (!partner) {
      throw new PartnerError("database_error", "Could not generate a unique referral code");
    }
  } catch (error) {
    if (invitation) {
      await releaseInvitationClaim(invitation.id, params.userId);
    }
    throw error;
  }

  await writeAuditEvent({
    actorUserId: params.userId,
    actorEmail: email,
    action: "partner.registered",
    entityType: "partner",
    entityId: partner.id,
    metadata: {
      invitationId: invitation?.id ?? null,
      sponsorPartnerId,
      isTestAccount: partner.isTestAccount,
    },
  });

  try {
    await createDefaultLinksForPartner(partner.id);
  } catch (error) {
    console.error("[partner-repository] Default link creation failed:", error);
  }

  return partner;
}

// ---------------------------------------------------------------------------
// Profile, onboarding, status
// ---------------------------------------------------------------------------

export async function updatePartnerProfile(
  partnerId: string,
  input: {
    fullName?: string;
    preferredLanguage?: string;
    timezone?: string;
    countryCode?: string | null;
    marketingChannels?: string[];
    intendedActivities?: string[];
  }
): Promise<PartnerRecord> {
  const patch: Record<string, unknown> = {};

  if (input.fullName !== undefined) patch.full_name = input.fullName.trim();
  if (input.preferredLanguage !== undefined) patch.preferred_language = input.preferredLanguage;
  if (input.timezone !== undefined) patch.timezone = input.timezone;
  if (input.countryCode !== undefined) {
    const countryCode = input.countryCode ? input.countryCode.trim().toUpperCase() : null;
    if (countryCode && !isRecognizedPartnerLocation(countryCode)) {
      throw new PartnerError("state_not_allowed", "Choose a country or territory");
    }
    patch.country_code = countryCode;
  }
  if (input.marketingChannels !== undefined) {
    patch.marketing_channels = input.marketingChannels.map((v) => v.trim()).filter(Boolean);
  }
  if (input.intendedActivities !== undefined) {
    patch.intended_activities = input.intendedActivities.map((v) => v.trim()).filter(Boolean);
  }

  return updatePartner(partnerId, patch);
}

function isMissingUsernameSchema(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    /partner_username_history|column .*username/i.test(message)
  );
}

export type UsernameOwner = { partnerId: string; username: string | null; retired: boolean };

export async function findUsernameOwner(username: string): Promise<UsernameOwner | null> {
  const normalized = username.trim().toLowerCase();
  const supabase = getSupabaseAdmin();
  const current = await supabase
    .from("partners")
    .select("id, username")
    .ilike("username", normalized)
    .maybeSingle();
  if (current.error) {
    if (isMissingUsernameSchema(current.error)) {
      throw new PartnerError("username_unavailable", "Username storage is not available");
    }
    dbError("Failed to look up username", current.error);
  }
  if (current.data?.id) {
    return {
      partnerId: current.data.id as string,
      username: (current.data.username as string | null) ?? normalized,
      retired: false,
    };
  }

  const retired = await supabase
    .from("partner_username_history")
    .select("partner_id, username")
    .ilike("username", normalized)
    .maybeSingle();
  if (retired.error) {
    if (isMissingUsernameSchema(retired.error)) {
      throw new PartnerError("username_unavailable", "Username storage is not available");
    }
    dbError("Failed to look up retired username", retired.error);
  }
  if (!retired.data?.partner_id) return null;
  const partner = await getPartnerById(retired.data.partner_id as string);
  return {
    partnerId: retired.data.partner_id as string,
    username: partner?.username ?? null,
    retired: true,
  };
}

/**
 * Sets the public username. Retires the previous one so it cannot be reassigned.
 * Does not change the partner id, referral code, sponsor, or commissions.
 */
export async function setPartnerUsername(
  partnerId: string,
  username: string
): Promise<PartnerRecord> {
  const partner = await getPartnerById(partnerId);
  if (!partner) throw new PartnerError("partner_not_found", "Partner not found");
  const parsed = validateUsername(username);
  if (!parsed.ok) throw new PartnerError("username_invalid", parsed.error);
  username = parsed.username;
  if (partner.username === username) return partner;

  const taken = await findUsernameOwner(username);
  if (taken && taken.partnerId !== partnerId) {
    throw new PartnerError("username_taken", "Username is taken");
  }

  const supabase = getSupabaseAdmin();
  if (partner.username) {
    const { error } = await supabase.from("partner_username_history").insert({
      partner_id: partnerId,
      username: partner.username,
    });
    if (error && !isUniqueViolation(error)) {
      if (isMissingUsernameSchema(error)) {
        throw new PartnerError("username_unavailable", "Username storage is not available");
      }
      dbError("Failed to retire username", error);
    }
  }

  const { data, error } = await supabase
    .from("partners")
    .update({ username, updated_at: nowIso() })
    .eq("id", partnerId)
    .select("*")
    .single();
  if (error) {
    if (isUniqueViolation(error)) throw new PartnerError("username_taken", "Username is taken");
    if (isMissingUsernameSchema(error)) {
      throw new PartnerError("username_unavailable", "Username storage is not available");
    }
    dbError("Failed to set username", error);
  }
  return mapPartnerRow(data as PartnerRow);
}

/** Meaningful activity (not logins). Revives dormant partners. */
export async function recordMeaningfulActivity(
  partnerId: string,
  at: Date = new Date()
): Promise<PartnerRecord> {
  const partner = await getPartnerById(partnerId);
  if (!partner) {
    throw new PartnerError("partner_not_found", "Partner not found");
  }

  const patch: Record<string, unknown> = { last_meaningful_activity_at: at.toISOString() };
  if (partner.accountStatus === "dormant") {
    patch.account_status = partner.payoutEligible
      ? "payout_ready"
      : partner.salesEligible
        ? "qualified"
        : "onboarding";
    patch.dormant_at = null;
  }

  return updatePartner(partnerId, patch);
}

/**
 * Records a sign-in separately from meaningful business activity.
 * Sign-in may reactivate a dormant account without deleting commissions,
 * changing sponsorship, or altering earning eligibility flags.
 */
export async function recordPartnerSignIn(
  partnerId: string,
  at: Date = new Date()
): Promise<PartnerRecord> {
  const partner = await getPartnerById(partnerId);
  if (!partner) {
    throw new PartnerError("partner_not_found", "Partner not found");
  }

  const reactivation: Record<string, unknown> = {};
  if (partner.accountStatus === "dormant") {
    reactivation.account_status = partner.payoutEligible
      ? "payout_ready"
      : partner.salesEligible
        ? "qualified"
        : partner.onboardingState.completedAt
          ? "registered"
          : "onboarding";
    reactivation.dormant_at = null;
  }

  try {
    return await updatePartner(partnerId, {
      last_sign_in_at: at.toISOString(),
      ...reactivation,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/last_sign_in_at/i.test(message) && !/42703/.test(message)) {
      throw error;
    }
    // Pre-017 schema: still reactivate dormant accounts without the sign-in column.
    if (Object.keys(reactivation).length === 0) {
      return partner;
    }
    return updatePartner(partnerId, reactivation);
  }
}

export async function updateOnboardingState(
  partnerId: string,
  step: number,
  state: Record<string, unknown>
): Promise<PartnerRecord> {
  const partner = await getPartnerById(partnerId);
  if (!partner) {
    throw new PartnerError("partner_not_found", "Partner not found");
  }

  const patch: Record<string, unknown> = {
    onboarding_step: Math.max(0, Math.floor(step)),
    onboarding_state: { ...partner.onboardingState, ...state },
    last_meaningful_activity_at: nowIso(),
  };
  if (partner.accountStatus === "registered" && step > 0) {
    patch.account_status = "onboarding";
  }

  return updatePartner(partnerId, patch);
}

export async function markKnowledgeCheckPassed(partnerId: string): Promise<PartnerRecord> {
  return updatePartner(partnerId, {
    knowledge_check_passed_at: nowIso(),
    last_meaningful_activity_at: nowIso(),
  });
}

export async function acceptAgreements(
  partnerId: string,
  input: {
    terms?: boolean;
    privacy?: boolean;
    marketingRules?: boolean;
    ipHash?: string | null;
    userAgent?: string | null;
  } = { terms: true, privacy: true, marketingRules: true }
): Promise<PartnerRecord> {
  const now = nowIso();
  const patch: Record<string, unknown> = { last_meaningful_activity_at: now };
  const acceptances: Array<{ agreement_type: string; version: string }> = [];

  if (input.terms) {
    patch.terms_version_accepted = PARTNER_AGREEMENT_VERSIONS.terms;
    patch.terms_accepted_at = now;
    acceptances.push({ agreement_type: "terms", version: PARTNER_AGREEMENT_VERSIONS.terms });
  }
  if (input.privacy) {
    patch.privacy_version_accepted = PARTNER_AGREEMENT_VERSIONS.privacy;
    patch.privacy_accepted_at = now;
    acceptances.push({ agreement_type: "privacy", version: PARTNER_AGREEMENT_VERSIONS.privacy });
  }
  if (input.marketingRules) {
    patch.marketing_rules_version_accepted = PARTNER_AGREEMENT_VERSIONS.marketingRules;
    patch.marketing_rules_accepted_at = now;
    acceptances.push({
      agreement_type: "marketing_rules",
      version: PARTNER_AGREEMENT_VERSIONS.marketingRules,
    });
  }

  if (acceptances.length > 0) {
    const { error } = await getSupabaseAdmin()
      .from("partner_agreement_acceptances")
      .upsert(
        acceptances.map((row) => ({
          partner_id: partnerId,
          ...row,
          accepted_at: now,
          ip_hash: input.ipHash ?? null,
          user_agent: input.userAgent?.slice(0, 500) ?? null,
        })),
        { onConflict: "partner_id,agreement_type,version", ignoreDuplicates: true }
      );

    if (error) {
      dbError("Failed to record agreement acceptance", error);
    }
  }

  return updatePartner(partnerId, patch);
}

function hasAcceptedAllAgreements(partner: PartnerRecord): boolean {
  return Boolean(
    partner.termsAcceptedAt && partner.privacyAcceptedAt && partner.marketingRulesAcceptedAt
  );
}

export async function setAccountStatus(
  partnerId: string,
  status: PartnerAccountStatus,
  options: { reason?: string | null; actor?: PartnerActor } = {}
): Promise<PartnerRecord> {
  const partner = await getPartnerById(partnerId);
  if (!partner) {
    throw new PartnerError("partner_not_found", "Partner not found");
  }

  const reason = options.reason?.trim() || null;
  if (status === "restricted" && !reason) {
    throw new PartnerError("state_not_allowed", "A reason is required to restrict a partner");
  }

  const updated = await updatePartner(partnerId, {
    account_status: status,
    restricted_reason: status === "restricted" ? reason : null,
    dormant_at: status === "dormant" ? nowIso() : null,
  });

  await writeAuditEvent({
    actorUserId: options.actor?.userId,
    actorEmail: options.actor?.email,
    action: "partner.status_changed",
    entityType: "partner",
    entityId: partnerId,
    metadata: { from: partner.accountStatus, to: status, reason },
  });
  return updated;
}

export async function setSalesEligible(
  partnerId: string,
  value: boolean,
  options: { actor?: PartnerActor; override?: boolean } = {}
): Promise<PartnerRecord> {
  const partner = await getPartnerById(partnerId);
  if (!partner) {
    throw new PartnerError("partner_not_found", "Partner not found");
  }

  if (value && !options.override) {
    if (partner.accountStatus === "restricted" || partner.accountStatus === "closed") {
      throw new PartnerError("state_not_allowed", "Restricted or closed partners cannot sell");
    }
    if (!partner.knowledgeCheckPassedAt || !hasAcceptedAllAgreements(partner)) {
      throw new PartnerError(
        "state_not_allowed",
        "Knowledge check and all agreements are required before sales eligibility"
      );
    }
  }

  const patch: Record<string, unknown> = { sales_eligible: value };
  if (value && (partner.accountStatus === "registered" || partner.accountStatus === "onboarding")) {
    patch.account_status = "qualified";
  }
  if (!value && (partner.accountStatus === "qualified" || partner.accountStatus === "payout_ready")) {
    patch.account_status = "onboarding";
  }

  const updated = await updatePartner(partnerId, patch);
  await writeAuditEvent({
    actorUserId: options.actor?.userId,
    actorEmail: options.actor?.email,
    action: "partner.sales_eligible_changed",
    entityType: "partner",
    entityId: partnerId,
    metadata: { value, override: options.override ?? false },
  });
  return updated;
}

export async function setPayoutEligible(
  partnerId: string,
  value: boolean,
  options: { actor?: PartnerActor; override?: boolean } = {}
): Promise<PartnerRecord> {
  const partner = await getPartnerById(partnerId);
  if (!partner) {
    throw new PartnerError("partner_not_found", "Partner not found");
  }

  if (value && !options.override) {
    if (!partner.salesEligible) {
      throw new PartnerError("state_not_allowed", "Sales eligibility is required for payouts");
    }
    if (partner.payoutVerificationStatus !== "verified") {
      throw new PartnerError("state_not_allowed", "Payout verification is required");
    }
  }

  const patch: Record<string, unknown> = { payout_eligible: value };
  if (value && partner.accountStatus === "qualified") {
    patch.account_status = "payout_ready";
  }
  if (!value && partner.accountStatus === "payout_ready") {
    patch.account_status = "qualified";
  }

  const updated = await updatePartner(partnerId, patch);
  await writeAuditEvent({
    actorUserId: options.actor?.userId,
    actorEmail: options.actor?.email,
    action: "partner.payout_eligible_changed",
    entityType: "partner",
    entityId: partnerId,
    metadata: { value, override: options.override ?? false },
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Offers & compensation plans
// ---------------------------------------------------------------------------

export async function listActiveOffers(): Promise<PartnerOffer[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_offers")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error) {
    dbError("Failed to load offers", error);
  }

  return (data ?? []).map((row) => mapPartnerOfferRow(row as PartnerOfferRow));
}

export async function getOfferBySlug(
  slug: string,
  options: { includeInactive?: boolean } = {}
): Promise<PartnerOffer | null> {
  let query = getSupabaseAdmin().from("partner_offers").select("*").eq("slug", slug);
  if (!options.includeInactive) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query.maybeSingle();
  if (error) {
    dbError("Failed to load offer", error);
  }

  return data ? mapPartnerOfferRow(data as PartnerOfferRow) : null;
}

export async function getOfferById(offerId: string): Promise<PartnerOffer | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_offers")
    .select("*")
    .eq("id", offerId)
    .maybeSingle();

  if (error) {
    dbError("Failed to load offer", error);
  }

  return data ? mapPartnerOfferRow(data as PartnerOfferRow) : null;
}

export async function getActiveCompensationPlan(): Promise<PartnerCompensationPlan | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_compensation_plans")
    .select("*")
    .eq("status", "active")
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    dbError("Failed to load compensation plan", error);
  }

  return data ? mapPartnerCompensationPlanRow(data as PartnerCompensationPlanRow) : null;
}

export async function getCompensationPlanById(
  planId: string
): Promise<PartnerCompensationPlan | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_compensation_plans")
    .select("*")
    .eq("id", planId)
    .maybeSingle();

  if (error) {
    dbError("Failed to load compensation plan", error);
  }

  return data ? mapPartnerCompensationPlanRow(data as PartnerCompensationPlanRow) : null;
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

export async function listPartnerLinks(partnerId: string): Promise<PartnerLink[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_links")
    .select("*")
    .eq("partner_id", partnerId)
    .order("created_at", { ascending: true });

  if (error) {
    dbError("Failed to load partner links", error);
  }

  return (data ?? []).map((row) => mapPartnerLinkRow(row as PartnerLinkRow));
}

export async function getPartnerLinkByCode(code: string): Promise<PartnerLink | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_links")
    .select("*")
    .eq("code", code.trim().toUpperCase())
    .maybeSingle();

  if (error) {
    dbError("Failed to load partner link", error);
  }

  return data ? mapPartnerLinkRow(data as PartnerLinkRow) : null;
}

const OFFER_LINK_DEFAULTS = {
  digital_product: { linkType: "product_purchase", destinationPath: ROUTES.creatorDevelopmentPlan },
  travel_introduction: {
    linkType: "travel_inquiry",
    destinationPath: ROUTES.partnersIntroTravel,
  },
  hospitality_campaign: {
    linkType: "business_opportunity",
    destinationPath: ROUTES.partnersIntroOpportunity,
  },
} as const;

/** Creates any missing default links (one per active offer). Returns newly created links. */
export async function createDefaultLinksForPartner(partnerId: string): Promise<PartnerLink[]> {
  const [offers, existing] = await Promise.all([listActiveOffers(), listPartnerLinks(partnerId)]);
  const created: PartnerLink[] = [];

  for (const offer of offers) {
    const defaults = OFFER_LINK_DEFAULTS[offer.kind];
    const alreadyExists = existing.some(
      (link) => link.offerId === offer.id && link.linkType === defaults.linkType
    );
    if (alreadyExists) {
      continue;
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { data, error } = await getSupabaseAdmin()
        .from("partner_links")
        .insert({
          partner_id: partnerId,
          offer_id: offer.id,
          link_type: defaults.linkType,
          code: generateLinkCode(),
          label: offer.title,
          destination_path: defaults.destinationPath,
        })
        .select("*")
        .single();

      if (isUniqueViolation(error)) {
        continue;
      }
      if (error) {
        dbError("Failed to create partner link", error);
      }

      created.push(mapPartnerLinkRow(data as PartnerLinkRow));
      break;
    }
  }

  return created;
}

export async function ensurePartnerLinks(partnerId: string): Promise<PartnerLink[]> {
  await createDefaultLinksForPartner(partnerId);
  return listPartnerLinks(partnerId);
}

// ---------------------------------------------------------------------------
// Admin listing
// ---------------------------------------------------------------------------

export type PartnerAdminFilters = {
  status?: PartnerAccountStatus;
  salesEligible?: boolean;
  payoutEligible?: boolean;
  isTestAccount?: boolean;
  sponsorPartnerId?: string;
  search?: string;
  limit?: number;
  offset?: number;
};

export async function listPartnersForAdmin(
  filters: PartnerAdminFilters = {}
): Promise<{ partners: PartnerRecord[]; total: number }> {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);

  let query = getSupabaseAdmin()
    .from("partners")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (filters.status) {
    query = query.eq("account_status", filters.status);
  } else {
    // Default active-partner admin view hides dormant accounts.
    query = query.neq("account_status", "dormant");
  }
  if (filters.salesEligible !== undefined) query = query.eq("sales_eligible", filters.salesEligible);
  if (filters.payoutEligible !== undefined) {
    query = query.eq("payout_eligible", filters.payoutEligible);
  }
  if (filters.isTestAccount !== undefined) query = query.eq("is_test_account", filters.isTestAccount);
  if (filters.sponsorPartnerId) query = query.eq("sponsor_partner_id", filters.sponsorPartnerId);

  const search = filters.search?.replace(/[^a-zA-Z0-9@._\- ]/g, "").trim();
  if (search) {
    query = query.or(
      `email.ilike.%${search}%,full_name.ilike.%${search}%,referral_code.ilike.%${search}%`
    );
  }

  const { data, error, count } = await query;
  if (error) {
    dbError("Failed to list partners", error);
  }

  return {
    partners: (data ?? []).map((row) => mapPartnerRow(row as PartnerRow)),
    total: count ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Earnings, commissions, network
// ---------------------------------------------------------------------------

export async function getEarningsSummary(partnerId: string): Promise<PartnerEarningsSummary> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_commission_allocations")
    .select("role, status, amount_cents, currency, metadata")
    .eq("partner_id", partnerId);

  if (error) {
    dbError("Failed to load earnings", error);
  }

  const summary: PartnerEarningsSummary = {
    currency: "usd",
    directPendingCents: 0,
    directApprovedCents: 0,
    directPayableCents: 0,
    directPaidCents: 0,
    sponsorPendingCents: 0,
    sponsorApprovedCents: 0,
    sponsorPayableCents: 0,
    sponsorPaidCents: 0,
    heldCents: 0,
    reversedCents: 0,
    clawbackCents: 0,
  };

  for (const row of data ?? []) {
    const amount = row.amount_cents as number;
    const status = row.status as CommissionStatus;
    const isDirect = row.role === "direct";
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;

    summary.currency = row.currency as string;
    summary.reversedCents += Number(metadata.reversedCents ?? 0);
    summary.clawbackCents += Number(metadata.clawbackCents ?? 0);

    if (status === "pending") {
      if (isDirect) summary.directPendingCents += amount;
      else summary.sponsorPendingCents += amount;
    } else if (status === "approved") {
      if (isDirect) summary.directApprovedCents += amount;
      else summary.sponsorApprovedCents += amount;
    } else if (status === "payable" || status === "payout_initiated") {
      if (isDirect) summary.directPayableCents += amount;
      else summary.sponsorPayableCents += amount;
    } else if (status === "paid") {
      if (isDirect) summary.directPaidCents += amount;
      else summary.sponsorPaidCents += amount;
    } else if (status === "held" || status === "disputed") {
      summary.heldCents += amount;
    }
  }

  return summary;
}

export async function listCommissions(
  partnerId: string,
  options: { status?: CommissionStatus; limit?: number } = {}
): Promise<PartnerCommissionAllocation[]> {
  let query = getSupabaseAdmin()
    .from("partner_commission_allocations")
    .select("*")
    .eq("partner_id", partnerId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 100, 1), 500));

  if (options.status) {
    query = query.eq("status", options.status);
  }

  const { data, error } = await query;
  if (error) {
    dbError("Failed to load commissions", error);
  }

  return (data ?? []).map((row) =>
    mapPartnerCommissionAllocationRow(row as PartnerCommissionAllocationRow)
  );
}

async function countPartnersSponsoredBy(sponsorIds: string[]): Promise<number> {
  let total = 0;

  for (let i = 0; i < sponsorIds.length; i += 100) {
    const { count, error } = await getSupabaseAdmin()
      .from("partners")
      .select("id", { count: "exact", head: true })
      .in("sponsor_partner_id", sponsorIds.slice(i, i + 100));

    if (error) {
      dbError("Failed to count network", error);
    }
    total += count ?? 0;
  }

  return total;
}

/** Counts only. Never returns recruit names, emails, or customer data. */
export async function getNetworkAggregate(partnerId: string): Promise<NetworkAggregate> {
  const supabase = getSupabaseAdmin();

  const { data: directRows, error: directError } = await supabase
    .from("partners")
    .select("id, sales_eligible")
    .eq("sponsor_partner_id", partnerId)
    .limit(5000);

  if (directError) {
    dbError("Failed to load network", directError);
  }

  const direct = directRows ?? [];
  const secondLevelCount =
    direct.length > 0 ? await countPartnersSponsoredBy(direct.map((row) => row.id as string)) : 0;

  const { count: directSalesCount, error: salesError } = await supabase
    .from("partner_commission_allocations")
    .select("id", { count: "exact", head: true })
    .eq("partner_id", partnerId)
    .eq("role", "direct")
    .neq("status", "reversed");

  if (salesError) {
    dbError("Failed to count direct sales", salesError);
  }

  return {
    directInviteCount: direct.length,
    directQualifiedCount: direct.filter((row) => row.sales_eligible).length,
    secondLevelCount,
    directSalesCount: directSalesCount ?? 0,
    explanation:
      "Network figures are counts only. Registering or inviting partners does not create income; commissions come from eligible verified customer sales.",
  };
}
