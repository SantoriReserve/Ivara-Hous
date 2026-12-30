"use server";

import { createHash } from "crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logAuthEvent } from "@/lib/auth/auth-events";
import { getCurrentUser } from "@/lib/auth/require-user";
import { normalizeEmail } from "@/lib/auth/normalize-email";
import { ROUTES } from "@/lib/constants";
import { gradeKnowledgeCheck } from "@/lib/partner/partner-knowledge-check";
import {
  PARTNER_ACTIVITY_VALUES,
  PARTNER_CHANNEL_VALUES,
  PARTNER_ONBOARDING_STEPS,
} from "@/lib/partner/partner-onboarding-content";
import {
  PARTNER_AGREEMENT_VERSIONS,
  isPartnerInvitationRequired,
  isPartnerPlatformEnabled,
} from "@/lib/partner/partner-config";
import { resolveIntroAttribution } from "@/lib/partner/partner-intro";
import { isRecognizedPartnerLocation, partnerLocationName } from "@/lib/partner/partner-locations";
import {
  PARTNER_APPLICATION_ACTIVITIES,
  PARTNER_APPLICATION_CHANNELS,
} from "@/lib/partner/partner-program-application-options";
import {
  notifyOwnerOfPartnerRegistration,
  recordPartnerRegistration,
} from "@/lib/partner/partner-registration";
import { sanitizePartnerInvitationCode } from "@/lib/partner/partner-program";
import {
  PartnerError,
  acceptAgreements,
  createPartnerFromInvitation,
  ensurePartnerLinks,
  findUsernameOwner,
  getInvitationByCode,
  getInvitationProblem,
  getPartnerByUserId,
  markKnowledgeCheckPassed,
  recordMeaningfulActivity,
  recordPartnerSignIn,
  setPartnerUsername,
  updateOnboardingState,
  updatePartnerProfile,
} from "@/lib/partner/partner-repository";
import {
  assertUsernameChangeAllowed,
  recordUsernameAttempt,
  validateUsername,
} from "@/lib/partner/partner-username";
import {
  SUPPORT_TICKET_CATEGORIES,
  createOpportunity,
  createSupportTicket,
  createTravelIntroduction,
} from "@/lib/partner/partner-portal-repository";
import {
  getSafePartnerNext,
  isOnboardingComplete,
  isPartnerRestricted,
} from "@/lib/partner/partner-session";
import type { PartnerRecord } from "@/lib/partner/partner-types";
import { getSiteUrl } from "@/lib/stripe";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const MIN_PASSWORD_LENGTH = 8;
const LAST_STEP = PARTNER_ONBOARDING_STEPS.length;

const GENERIC_ERROR = "Something went wrong. Please try again in a moment.";

export type PartnerActionResult<T extends object = Record<never, never>> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function isChecked(formData: FormData, key: string): boolean {
  const value = formData.get(key);
  return value === "on" || value === "true" || value === "1";
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the form and try again.";
}

function partnerErrorMessage(error: PartnerError): string {
  switch (error.code) {
    case "invitation_required":
      return "A partner invitation code is required.";
    case "invitation_invalid":
      return "That invitation code isn't valid. Check it and try again.";
    case "invitation_expired":
      return "That invitation has expired. Ask Ivara Hous for a new one.";
    case "invitation_used":
      return "That invitation has already been used.";
    case "invitation_email_mismatch":
      return "This invitation was issued to a different email address. Use the email it was sent to.";
    case "state_not_allowed":
      return "That isn't available for your account right now.";
    case "username_taken":
      return "That username is already taken.";
    case "username_invalid":
      return error.message;
    case "username_unavailable":
      return "Usernames are not ready on this database yet. Apply migration 014, then try again.";
    default:
      return GENERIC_ERROR;
  }
}

async function getActionPartner(): Promise<PartnerRecord | null> {
  if (!isPartnerPlatformEnabled()) return null;
  const user = await getCurrentUser();
  if (!user) return null;
  return getPartnerByUserId(user.id);
}

async function hashedClientIp(): Promise<string | null> {
  const headerList = await headers();
  const forwarded = headerList.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || headerList.get("x-real-ip");
  return ip ? createHash("sha256").update(ip).digest("hex") : null;
}

function resolvePostAuthPath(partner: PartnerRecord | null, next?: string | null): string {
  if (!partner) return ROUTES.partnersRegister;
  if (isPartnerRestricted(partner)) return ROUTES.partnersDashboard;
  if (!isOnboardingComplete(partner)) return ROUTES.partnersOnboarding;
  return getSafePartnerNext(next) ?? ROUTES.partnersDashboard;
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

export async function partnerSignInAction(formData: FormData): Promise<PartnerActionResult> {
  if (!isPartnerPlatformEnabled()) {
    return fail("The Partner Platform is not available right now.");
  }

  const email = normalizeEmail(text(formData, "email"));
  const password = String(formData.get("password") ?? "");
  const next = text(formData, "next");

  if (!email || !password) {
    return fail("Enter your email and password.");
  }

  let destination: string;
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.user) {
      logAuthEvent("login.failure", { email, source: "partner", code: error?.code ?? null });
      return fail(
        "We couldn't sign you in with those details. Check your email and password, or use Forgot Password."
      );
    }

    if (!data.user.email_confirmed_at) {
      await supabase.auth.signOut();
      return fail("Verify your email before signing in. Check your inbox for the confirmation link.");
    }

    logAuthEvent("login.success", { email, userId: data.user.id, source: "partner" });
    let partner = await getPartnerByUserId(data.user.id);
    if (partner) {
      try {
        partner = await recordPartnerSignIn(partner.id);
      } catch (signInError) {
        console.error("[partner-actions] sign-in activity update failed:", signInError);
      }
    }
    destination = resolvePostAuthPath(partner, next);
  } catch (error) {
    console.error("[partner-actions] sign-in failed:", error);
    return fail(GENERIC_ERROR);
  }

  redirect(destination);
}

export async function resendPartnerVerificationAction(): Promise<void> {
  const user = await getCurrentUser();
  if (!user?.email) {
    redirect(`${ROUTES.partnersVerifyEmail}?error=${encodeURIComponent("Sign in or register first, then resend the verification email.")}`);
  }
  if (user.emailConfirmed) {
    redirect(ROUTES.partnersOnboarding);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: user.email,
    options: {
      emailRedirectTo: `${getSiteUrl()}${ROUTES.authCallback}?next=${encodeURIComponent(
        `${ROUTES.partnersOnboarding}?welcome=1`
      )}`,
    },
  });

  if (error) {
    redirect(
      `${ROUTES.partnersVerifyEmail}?error=${encodeURIComponent("We could not resend the verification email. Try again in a moment.")}`
    );
  }

  redirect(`${ROUTES.partnersVerifyEmail}?sent=1`);
}

export async function registerPartnerAction(
  formData: FormData
): Promise<PartnerActionResult<{ verificationRequired: boolean; email: string }>> {
  if (!isPartnerPlatformEnabled()) {
    return fail("The Partner Platform is not available right now.");
  }

  try {
    const existingUser = await getCurrentUser();
    const fullName = text(formData, "fullName");
    const invitationCode = sanitizePartnerInvitationCode(text(formData, "invitationCode")) ?? "";
    const email = existingUser?.email ?? normalizeEmail(text(formData, "email"));
    const password = String(formData.get("password") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");
    const countryCode = text(formData, "countryCode").toUpperCase();
    const activities = formData
      .getAll("activities")
      .map((value) => String(value))
      .filter((value) => PARTNER_APPLICATION_ACTIVITIES.some((item) => item.value === value));
    const channels = formData
      .getAll("channels")
      .map((value) => String(value))
      .filter((value) => PARTNER_APPLICATION_CHANNELS.some((item) => item.value === value));
    const privacyConsent = isChecked(formData, "privacyConsent");
    const marketingOptIn = isChecked(formData, "marketingOptIn");
    const honeypot = text(formData, "companyWebsite");
    const sponsorReference = text(formData, "sponsorReference");

    if (honeypot) return fail("We could not create this account.");
    if (fullName.length < 2) return fail("Enter your full name.");
    if (!z.string().email().safeParse(email).success) return fail("Enter a valid email address.");
    if (!privacyConsent) return fail("Confirm that Ivara Hous may store this registration.");
    if (countryCode && !isRecognizedPartnerLocation(countryCode)) {
      return fail("Choose a country or territory.");
    }
    if (activities.length < 1) return fail("Choose at least one intended partner activity.");

    if (!existingUser) {
      if (password.length < MIN_PASSWORD_LENGTH) {
        return fail(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      }
      if (password !== confirmPassword) return fail("Passwords do not match.");
    }

    if (!invitationCode && isPartnerInvitationRequired()) {
      return fail("A partner invitation code is required during private testing.");
    }

    if (invitationCode) {
      const invitation = await getInvitationByCode(invitationCode);
      const problem = getInvitationProblem(invitation, email);
      if (problem) {
        return fail(partnerErrorMessage(new PartnerError(problem, problem)));
      }
    }

    if (existingUser) {
      const existingPartner = await getPartnerByUserId(existingUser.id);
      if (existingPartner) {
        redirect(resolvePostAuthPath(existingPartner));
      }
    }

    let userId = existingUser?.id ?? null;
    let hasSession = Boolean(existingUser);

    if (!userId) {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: `${getSiteUrl()}${ROUTES.authCallback}?next=${encodeURIComponent(
            `${ROUTES.partnersOnboarding}?welcome=1`
          )}`,
        },
      });

      const alreadyRegistered =
        (data.user && (data.user.identities?.length ?? 0) === 0) ||
        /already|registered|exists/i.test(error?.message ?? "");

      if (alreadyRegistered) {
        return fail(
          "An account with this email already exists. Sign in first, then return here to finish joining Ivara Partners."
        );
      }
      if (error || !data.user) {
        logAuthEvent("login.failure", { email, source: "partner_register", message: error?.message });
        return fail("We couldn't create your account right now. Please try again in a moment.");
      }

      userId = data.user.id;
      hasSession = Boolean(data.session);
    }

    let sponsorPartnerId: string | null = null;
    let sponsorKind: "invitation" | "username" | null = null;
    if (invitationCode) {
      const invitation = await getInvitationByCode(invitationCode);
      if (invitation?.sponsorPartnerId) {
        sponsorPartnerId = invitation.sponsorPartnerId;
        sponsorKind = "invitation";
      }
    } else if (sponsorReference) {
      const username = sponsorReference.trim().toLowerCase().replace(/^@/, "");
      if (username) {
        const owner = await findUsernameOwner(username);
        if (owner?.partnerId) {
          sponsorPartnerId = owner.partnerId;
          sponsorKind = "username";
        }
      }
    }

    let partner = await createPartnerFromInvitation({
      userId,
      email,
      fullName,
      invitationCode: invitationCode || null,
      sponsorPartnerId,
    });

    partner = await updatePartnerProfile(partner.id, {
      fullName,
      countryCode: countryCode || null,
      intendedActivities: activities,
      marketingChannels: channels,
    });

    const ipHash = await hashedClientIp();
    try {
      const registration = await recordPartnerRegistration({
        partner,
        fullName,
        email,
        countryCode: countryCode || null,
        activities,
        channels,
        privacyAccepted: privacyConsent,
        marketingOptIn,
        sponsorReference: sponsorReference || invitationCode || null,
        sponsorKind,
        sponsorPartnerId,
        ipHash,
      });
      await notifyOwnerOfPartnerRegistration({
        registrationId: registration.id,
        reference: registration.reference,
        fullName,
        email,
        countryName: (countryCode && partnerLocationName(countryCode)) || "Not provided",
        activities,
        submittedAt: new Date().toISOString(),
      });
    } catch (registrationError) {
      console.error("[partner-actions] registration record/notify failed:", registrationError);
    }

    if (hasSession) {
      const supabase = await createSupabaseServerClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user?.email_confirmed_at) {
        redirect(ROUTES.partnersVerifyEmail);
      }
      redirect(resolvePostAuthPath(partner));
    }

    return { ok: true, verificationRequired: true, email };
  } catch (error) {
    if (error instanceof PartnerError) {
      return fail(partnerErrorMessage(error));
    }
    // redirect() throws a control-flow error that must propagate.
    if (error instanceof Error && error.message === "NEXT_REDIRECT") throw error;
    if (typeof error === "object" && error && "digest" in error) throw error;
    console.error("[partner-actions] register failed:", error);
    return fail(GENERIC_ERROR);
  }
}

// ---------------------------------------------------------------------------
// Onboarding
// ---------------------------------------------------------------------------

const timezoneSchema = z
  .string()
  .trim()
  .min(1, "Choose a timezone.")
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Choose a valid timezone.");

const acknowledgement = (message: string) => z.literal(true, { errorMap: () => ({ message }) });

const onboardingStepSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal(1) }),
  z.object({
    step: z.literal(2),
    fullName: z.string().trim().min(2, "Enter your full name.").max(120),
    timezone: timezoneSchema,
  }),
  z.object({
    step: z.literal(3),
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .refine((code) => isRecognizedPartnerLocation(code), "Choose a country or territory."),
  }),
  z.object({
    step: z.literal(4),
    activities: z
      .array(z.enum(PARTNER_ACTIVITY_VALUES))
      .min(1, "Choose at least one way you plan to help."),
    channels: z.array(z.enum(PARTNER_CHANNEL_VALUES)).default([]),
  }),
  z.object({
    step: z.literal(5),
    acknowledged: acknowledgement("Confirm you have reviewed the offers."),
  }),
  z.object({
    step: z.literal(6),
    acknowledged: acknowledgement("Confirm you have reviewed the conversation guidance."),
  }),
  z.object({
    step: z.literal(8),
    acknowledged: acknowledgement("Confirm you understand how compensation works."),
  }),
  z.object({
    step: z.literal(10),
    acknowledged: acknowledgement("Confirm you understand payouts are not currently available."),
  }),
]);

export type OnboardingStepInput = z.input<typeof onboardingStepSchema>;

function nextOnboardingStep(partner: PartnerRecord, completedStep: number): number {
  return Math.min(LAST_STEP, Math.max(partner.onboardingStep, completedStep + 1));
}

function hasCurrentAgreements(partner: PartnerRecord): boolean {
  return (
    partner.termsVersionAccepted === PARTNER_AGREEMENT_VERSIONS.terms &&
    partner.privacyVersionAccepted === PARTNER_AGREEMENT_VERSIONS.privacy &&
    partner.marketingRulesVersionAccepted === PARTNER_AGREEMENT_VERSIONS.marketingRules
  );
}

export async function saveOnboardingStepAction(
  input: OnboardingStepInput
): Promise<PartnerActionResult<{ nextStep: number }>> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (isPartnerRestricted(partner)) return fail("Onboarding isn't available for this account.");

    const parsed = onboardingStepSchema.safeParse(input);
    if (!parsed.success) return fail(firstIssue(parsed.error));
    const data = parsed.data;

    const reached = Math.max(partner.onboardingStep, 1);
    if (data.step > reached) return fail("Complete the earlier steps first.");
    if (data.step >= 8 && !partner.knowledgeCheckPassedAt) {
      return fail("Pass the knowledge check before continuing.");
    }

    const nowIso = new Date().toISOString();
    let state: Record<string, unknown> = {};

    switch (data.step) {
      case 1:
        state = { startedAt: partner.onboardingState.startedAt ?? nowIso };
        break;
      case 2:
        await updatePartnerProfile(partner.id, {
          fullName: data.fullName,
          timezone: data.timezone,
        });
        break;
      case 3:
        await updatePartnerProfile(partner.id, { countryCode: data.countryCode });
        break;
      case 4:
        await updatePartnerProfile(partner.id, {
          intendedActivities: data.activities,
          marketingChannels: data.channels,
        });
        break;
      case 5:
        state = { offersAcknowledgedAt: nowIso };
        break;
      case 6:
        state = { scenariosAcknowledgedAt: nowIso };
        break;
      case 8:
        state = { compensationAcknowledgedAt: nowIso };
        break;
      case 10:
        state = { payoutNoticeAcknowledgedAt: nowIso };
        break;
    }

    const nextStep = nextOnboardingStep(partner, data.step);
    await updateOnboardingState(partner.id, nextStep, state);
    revalidatePath(ROUTES.partnersOnboarding);
    return { ok: true, nextStep };
  } catch (error) {
    if (error instanceof PartnerError) return fail(partnerErrorMessage(error));
    console.error("[partner-actions] saveOnboardingStep failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export type KnowledgeCheckActionResult = PartnerActionResult<{
  passed: boolean;
  correctCount: number;
  total: number;
  results: { questionId: string; correct: boolean; explanation: string }[];
}>;

export async function submitKnowledgeCheckAction(
  answers: Record<string, string>
): Promise<KnowledgeCheckActionResult> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (isPartnerRestricted(partner)) return fail("Onboarding isn't available for this account.");
    if (Math.max(partner.onboardingStep, 1) < 7) return fail("Complete the earlier steps first.");

    const safeAnswers: Record<string, string> = {};
    for (const [key, value] of Object.entries(answers ?? {})) {
      if (typeof value === "string") safeAnswers[key.slice(0, 64)] = value.slice(0, 16);
    }

    const graded = gradeKnowledgeCheck(safeAnswers);
    const previous = (partner.onboardingState.knowledgeCheck ?? {}) as { attempts?: number };

    const nowIso = new Date().toISOString();
    const knowledgeCheck = {
      attempts: (previous.attempts ?? 0) + 1,
      lastCorrectCount: graded.correctCount,
      lastAttemptAt: nowIso,
    };

    if (graded.passed) {
      if (!partner.knowledgeCheckPassedAt) {
        await markKnowledgeCheckPassed(partner.id);
      }
      await updateOnboardingState(partner.id, nextOnboardingStep(partner, 7), { knowledgeCheck });
    } else {
      await updateOnboardingState(partner.id, Math.max(partner.onboardingStep, 7), {
        knowledgeCheck,
      });
    }

    return { ok: true, ...graded };
  } catch (error) {
    console.error("[partner-actions] submitKnowledgeCheck failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export async function acceptAgreementsAction(input: {
  terms: boolean;
  privacy: boolean;
  marketingRules: boolean;
}): Promise<PartnerActionResult<{ nextStep: number }>> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (isPartnerRestricted(partner)) return fail("Onboarding isn't available for this account.");
    if (Math.max(partner.onboardingStep, 1) < 9 || !partner.knowledgeCheckPassedAt) {
      return fail("Complete the earlier steps first.");
    }
    if (input?.terms !== true || input?.privacy !== true || input?.marketingRules !== true) {
      return fail("Accept all three agreements to continue.");
    }

    const headerList = await headers();
    await acceptAgreements(partner.id, {
      terms: true,
      privacy: true,
      marketingRules: true,
      ipHash: await hashedClientIp(),
      userAgent: headerList.get("user-agent"),
    });

    const nextStep = nextOnboardingStep(partner, 9);
    await updateOnboardingState(partner.id, nextStep, {
      agreementsAcceptedAt: new Date().toISOString(),
      agreementVersions: { ...PARTNER_AGREEMENT_VERSIONS },
    });
    revalidatePath(ROUTES.partnersOnboarding);
    return { ok: true, nextStep };
  } catch (error) {
    console.error("[partner-actions] acceptAgreements failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export async function completeOnboardingAction(): Promise<PartnerActionResult> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (isPartnerRestricted(partner)) return fail("Onboarding isn't available for this account.");

    const state = partner.onboardingState;
    const ready =
      partner.onboardingStep >= LAST_STEP &&
      Boolean(partner.knowledgeCheckPassedAt) &&
      hasCurrentAgreements(partner) &&
      Boolean(state.offersAcknowledgedAt) &&
      Boolean(state.scenariosAcknowledgedAt) &&
      Boolean(state.compensationAcknowledgedAt) &&
      Boolean(state.payoutNoticeAcknowledgedAt) &&
      partner.countryCode;

    if (!ready) {
      return fail("A few earlier steps are incomplete. Step back through the list to finish them.");
    }

    await updateOnboardingState(partner.id, LAST_STEP, {
      completedAt: state.completedAt ?? new Date().toISOString(),
    });
    const { getPartnerById } = await import("@/lib/partner/partner-repository");
    const { applyAutomaticPartnerEligibility } = await import(
      "@/lib/partner/partner-eligibility-apply"
    );
    const refreshed = (await getPartnerById(partner.id)) ?? partner;
    await applyAutomaticPartnerEligibility(refreshed, { emailConfirmed: true });
    await recordMeaningfulActivity(partner.id);
  } catch (error) {
    if (error instanceof PartnerError) return fail(partnerErrorMessage(error));
    console.error("[partner-actions] completeOnboarding failed:", error);
    return fail(GENERIC_ERROR);
  }

  revalidatePath(ROUTES.partnersDashboard, "layout");
  redirect(ROUTES.partnersDashboard);
}

// ---------------------------------------------------------------------------
// Dashboard actions
// ---------------------------------------------------------------------------

const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name.").max(120),
  timezone: timezoneSchema,
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .refine((code) => isRecognizedPartnerLocation(code), "Choose a country or territory."),
  activities: z.array(z.enum(PARTNER_ACTIVITY_VALUES)).default([]),
  channels: z.array(z.enum(PARTNER_CHANNEL_VALUES)).default([]),
});

export async function updatePartnerProfileAction(
  formData: FormData
): Promise<PartnerActionResult> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");

    const parsed = profileSchema.safeParse({
      fullName: text(formData, "fullName"),
      timezone: text(formData, "timezone"),
      countryCode: text(formData, "countryCode"),
      activities: formData.getAll("activities").map(String),
      channels: formData.getAll("channels").map(String),
    });
    if (!parsed.success) return fail(firstIssue(parsed.error));

    await updatePartnerProfile(partner.id, {
      fullName: parsed.data.fullName,
      timezone: parsed.data.timezone,
      countryCode: parsed.data.countryCode,
      intendedActivities: parsed.data.activities,
      marketingChannels: parsed.data.channels,
    });
    revalidatePath(ROUTES.partnersSettings);
    revalidatePath(ROUTES.partnersDashboard, "layout");
    return { ok: true };
  } catch (error) {
    console.error("[partner-actions] updateProfile failed:", error);
    return fail(GENERIC_ERROR);
  }
}

const ticketSchema = z.object({
  category: z.enum(SUPPORT_TICKET_CATEGORIES),
  subject: z.string().trim().min(3, "Add a short subject.").max(200),
  body: z.string().trim().min(10, "Describe your question in a little more detail.").max(5000),
});

export async function createSupportTicketAction(
  formData: FormData
): Promise<PartnerActionResult<{ ticketId: string }>> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");

    const parsed = ticketSchema.safeParse({
      category: text(formData, "category") || "general",
      subject: text(formData, "subject"),
      body: text(formData, "body"),
    });
    if (!parsed.success) return fail(firstIssue(parsed.error));

    const ticket = await createSupportTicket({ partnerId: partner.id, ...parsed.data });
    revalidatePath(ROUTES.partnersSupport);
    return { ok: true, ticketId: ticket.id };
  } catch (error) {
    console.error("[partner-actions] createSupportTicket failed:", error);
    return fail(GENERIC_ERROR);
  }
}

const optionalText = (max: number) => z.string().trim().max(max).optional().default("");

const opportunitySchema = z.object({
  companyName: z.string().trim().min(2, "Enter the company or brand name.").max(200),
  propertyName: optionalText(200),
  contactName: z.string().trim().min(2, "Enter a contact name.").max(200),
  contactEmail: z.string().trim().email("Enter a valid contact email."),
  contactPhone: optionalText(60),
  contactSource: optionalText(300),
  needs: optionalText(3000),
  budgetRange: optionalText(120),
  dates: optionalText(300),
  deliverables: optionalText(3000),
  creatorSuggestions: optionalText(3000),
});

function opportunityFields(formData: FormData) {
  return {
    companyName: text(formData, "companyName"),
    propertyName: text(formData, "propertyName"),
    contactName: text(formData, "contactName"),
    contactEmail: text(formData, "contactEmail"),
    contactPhone: text(formData, "contactPhone"),
    contactSource: text(formData, "contactSource"),
    needs: text(formData, "needs"),
    budgetRange: text(formData, "budgetRange"),
    dates: text(formData, "dates"),
    deliverables: text(formData, "deliverables"),
    creatorSuggestions: text(formData, "creatorSuggestions"),
  };
}

export async function createOpportunityAction(
  formData: FormData
): Promise<PartnerActionResult<{ duplicateReview: boolean }>> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (!partner.salesEligible || isPartnerRestricted(partner)) {
      return fail("Finish onboarding before registering opportunities.");
    }
    if (!isChecked(formData, "permissionConfirmed")) {
      return fail("Confirm you have permission to share these contact details with Ivara Hous.");
    }

    const parsed = opportunitySchema.safeParse(opportunityFields(formData));
    if (!parsed.success) return fail(firstIssue(parsed.error));

    const result = await createOpportunity({
      partnerId: partner.id,
      ...parsed.data,
      contactSource: parsed.data.contactSource || "partner_registered",
    });
    await recordMeaningfulActivity(partner.id);
    revalidatePath(ROUTES.partnersOpportunities);
    return { ok: true, duplicateReview: result.duplicateReview };
  } catch (error) {
    console.error("[partner-actions] createOpportunity failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export type CopySafeLink = {
  id: string;
  label: string;
  url: string;
  clickCount: number;
  isActive: boolean;
};

/**
 * Ensures every active offer has a link and returns only copy-safe fields
 * (absolute URL + display label). Internal ids/partner ids are never embedded in URLs.
 */
export async function ensurePartnerLinksAction(): Promise<
  PartnerActionResult<{ links: CopySafeLink[] }>
> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (!partner.salesEligible || isPartnerRestricted(partner)) {
      return fail("Links become available once onboarding is complete.");
    }

    const links = await ensurePartnerLinks(partner.id);
    const siteUrl = getSiteUrl();
    revalidatePath(ROUTES.partnersLinks);
    return {
      ok: true,
      links: links.map((link) => ({
        id: link.id,
        label: link.label,
        url: `${siteUrl}${ROUTES.partnersR}/${link.code}`,
        clickCount: link.clickCount,
        isActive: link.isActive,
      })),
    };
  } catch (error) {
    console.error("[partner-actions] ensurePartnerLinks failed:", error);
    return fail(GENERIC_ERROR);
  }
}

// ---------------------------------------------------------------------------
// Public attributed intake forms
// ---------------------------------------------------------------------------

const INTRO_EXPIRED_ERROR =
  "This introduction page is only available through a personal link and has expired. Please contact Ivara Hous directly.";

const travelSchema = z.object({
  travelerName: z.string().trim().min(2, "Enter your name.").max(200),
  travelerEmail: z.string().trim().email("Enter a valid email address."),
  travelerPhone: optionalText(60),
  destination: optionalText(300),
  travelDates: optionalText(300),
  flexibility: optionalText(300),
  partySize: optionalText(60),
  budgetRange: optionalText(120),
  preferences: optionalText(3000),
});

export async function submitTravelIntroductionAction(
  formData: FormData
): Promise<PartnerActionResult> {
  try {
    // Honeypot: real visitors never see or fill this field.
    if (text(formData, "company_website")) return { ok: true };

    if (!isChecked(formData, "followUpPermission")) {
      return fail("Please confirm Ivara Hous may contact you about this request.");
    }

    const parsed = travelSchema.safeParse({
      travelerName: text(formData, "travelerName"),
      travelerEmail: text(formData, "travelerEmail"),
      travelerPhone: text(formData, "travelerPhone"),
      destination: text(formData, "destination"),
      travelDates: text(formData, "travelDates"),
      flexibility: text(formData, "flexibility"),
      partySize: text(formData, "partySize"),
      budgetRange: text(formData, "budgetRange"),
      preferences: text(formData, "preferences"),
    });
    if (!parsed.success) return fail(firstIssue(parsed.error));

    const attribution = await resolveIntroAttribution("travel_inquiry");
    if (!attribution) return fail(INTRO_EXPIRED_ERROR);

    await createTravelIntroduction({
      partnerId: attribution.partnerId,
      linkId: attribution.linkId,
      followUpPermission: true,
      ...parsed.data,
    });
    await recordMeaningfulActivity(attribution.partnerId).catch(() => undefined);
    return { ok: true };
  } catch (error) {
    console.error("[partner-actions] submitTravelIntroduction failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export async function submitOpportunityIntroAction(
  formData: FormData
): Promise<PartnerActionResult> {
  try {
    if (text(formData, "company_website")) return { ok: true };

    if (!isChecked(formData, "followUpPermission")) {
      return fail("Please confirm Ivara Hous may contact you about this request.");
    }

    const parsed = opportunitySchema.safeParse({
      ...opportunityFields(formData),
      contactSource: "prospect_form",
      creatorSuggestions: "",
    });
    if (!parsed.success) return fail(firstIssue(parsed.error));

    const attribution = await resolveIntroAttribution("business_opportunity");
    if (!attribution) return fail(INTRO_EXPIRED_ERROR);

    await createOpportunity({
      partnerId: attribution.partnerId,
      linkId: attribution.linkId,
      ...parsed.data,
    });
    await recordMeaningfulActivity(attribution.partnerId).catch(() => undefined);
    return { ok: true };
  } catch (error) {
    console.error("[partner-actions] submitOpportunityIntro failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export async function requestAccountClosureAction(): Promise<PartnerActionResult> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (partner.accountStatus === "closed") return fail("This account is already closed.");

    await createSupportTicket({
      partnerId: partner.id,
      category: "compliance",
      subject: "Close my partner account",
      body: "The partner requested account closure from settings. Recorded commissions stay subject to refund, hold, dispute, and payout rules.",
    });
    revalidatePath(ROUTES.partnersSettings);
    revalidatePath(ROUTES.partnersSupport);
    return { ok: true };
  } catch (error) {
    console.error("[partner-actions] account closure request failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export async function runPartnerTestMoneyPreviewAction(
  formData: FormData
): Promise<PartnerActionResult<{ message: string }>> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (!partner.isTestAccount || !partner.username?.startsWith("preview-")) {
      return fail("The labeled test-money preview is limited to isolated preview accounts.");
    }
    const { runLabeledTestPayoutPreview } = await import("@/lib/partner/payout-simulation");
    const phase = text(formData, "phase") === "complete" ? "complete" : "fail";
    const result = await runLabeledTestPayoutPreview(phase);
    revalidatePath(ROUTES.partnersPayouts);
    revalidatePath(ROUTES.partnersEarnings);
    return { ok: true, message: result.message };
  } catch (error) {
    console.error("[partner-actions] test-money preview failed:", error);
    return fail(error instanceof Error ? error.message : GENERIC_ERROR);
  }
}

export async function setUsernameAction(formData: FormData): Promise<PartnerActionResult> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    if (isPartnerRestricted(partner)) return fail("This account cannot change its username.");

    const parsed = validateUsername(text(formData, "username"));
    if (!parsed.ok) return fail(parsed.error);
    const limited = assertUsernameChangeAllowed(partner.id);
    if (limited) return fail(limited);
    recordUsernameAttempt(partner.id);
    if (partner.username !== parsed.username) {
      await setPartnerUsername(partner.id, parsed.username);
    }

    const showPublicName = isChecked(formData, "showPublicName");
    await updateOnboardingState(partner.id, partner.onboardingStep, {
      showPublicName,
    });
    revalidatePath(ROUTES.partnersSettings);
    revalidatePath(ROUTES.partnersLinks);
    revalidatePath(ROUTES.partnersDashboard);
    return { ok: true };
  } catch (error) {
    if (error instanceof PartnerError) return fail(partnerErrorMessage(error));
    console.error("[partner-actions] setUsername failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export async function savePartnerGuideAction(input: {
  step?: number;
  skipped?: boolean;
  completed?: boolean;
  dismissChecklist?: boolean;
  replay?: boolean;
  visitedResources?: boolean;
  copiedFirstLink?: boolean;
}): Promise<PartnerActionResult> {
  try {
    const partner = await getActionPartner();
    if (!partner) return fail("Your session has expired. Sign in again.");
    const current = (partner.onboardingState.guide ?? {}) as Record<string, unknown>;
    const now = new Date().toISOString();
    const guide = {
      ...current,
      ...(input.replay ? { step: 0, skippedAt: null, completedAt: null } : {}),
      ...(typeof input.step === "number" ? { step: input.step } : {}),
      ...(input.skipped ? { skippedAt: now, completedAt: null } : {}),
      ...(input.completed ? { completedAt: now, skippedAt: null } : {}),
      ...(input.dismissChecklist ? { dismissedChecklistAt: now } : {}),
      ...(input.visitedResources ? { visitedResourcesAt: now } : {}),
      ...(input.copiedFirstLink ? { copiedFirstLinkAt: now } : {}),
    };
    await updateOnboardingState(partner.id, Math.max(partner.onboardingStep, 1), { guide });
    revalidatePath(ROUTES.partnersDashboard);
    revalidatePath(ROUTES.partnersResources);
    return { ok: true };
  } catch (error) {
    console.error("[partner-actions] savePartnerGuide failed:", error);
    return fail(GENERIC_ERROR);
  }
}
