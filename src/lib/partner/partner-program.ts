import { ROUTES } from "@/lib/constants";
import {
  isPartnerCompensationSchedulePublic,
  isPartnerPublicEnrollmentEnabled,
  isPartnerPublicPageEnabled,
} from "@/lib/partner/partner-config";

export type PartnerProgramCta = {
  enrollmentOpen: boolean;
  status: string;
  primaryHref: string;
  primaryLabel: string;
  secondaryHref: string;
  secondaryLabel: string;
  registerHref: string | null;
};

/** Keeps invitation codes on the existing register route without accepting arbitrary query text. */
export function sanitizePartnerInvitationCode(value: string | null | undefined): string | null {
  if (!value) return null;
  const code = value.trim().toUpperCase().slice(0, 40);
  return /^[A-Z0-9-]{4,40}$/.test(code) ? code : null;
}

/**
 * Public program CTA. When self-service enrollment is on, primary action is Join.
 * Joining does not activate live charges or payouts.
 */
export function getPublishedPartnerProgramCta(): PartnerProgramCta {
  return getPartnerProgramCta({
    enrollmentOpen: isPartnerPublicEnrollmentEnabled(),
  });
}

export function getPartnerProgramCta(input: {
  enrollmentOpen?: boolean;
  invitationCode?: string | null;
  sponsorReference?: string | null;
}): PartnerProgramCta {
  const enrollmentOpen = input.enrollmentOpen ?? isPartnerPublicEnrollmentEnabled();
  const invitationCode = sanitizePartnerInvitationCode(input.invitationCode);
  const sponsor = input.sponsorReference?.trim().slice(0, 64) || null;
  if (!enrollmentOpen) {
    return {
      enrollmentOpen: false,
      status: "Enrollment is not open yet.",
      primaryHref: ROUTES.partnersLogin,
      primaryLabel: "Partner Login",
      secondaryHref: ROUTES.contact,
      secondaryLabel: "Contact Ivara Hous",
      registerHref: null,
    };
  }

  const query = new URLSearchParams();
  if (invitationCode) query.set("code", invitationCode);
  if (sponsor) query.set("sponsor", sponsor);
  const registerHref = query.toString()
    ? `${ROUTES.partnersRegister}?${query.toString()}`
    : ROUTES.partnersRegister;
  return {
    enrollmentOpen: true,
    status: "Join Ivara Partners. Onboarding and earning eligibility remain separate steps.",
    primaryHref: registerHref,
    primaryLabel: "Join Ivara Partners",
    secondaryHref: ROUTES.partnersLogin,
    secondaryLabel: "Partner Login",
    registerHref,
  };
}

/**
 * Local `next dev` only. Vercel production, Vercel preview, and any `NODE_ENV=production`
 * process are refused so a deploy cannot show the unapproved schedule by default.
 */
export function isLocalCompensationPreview(env?: {
  vercelEnv?: string | null;
  nodeEnv?: string | null;
}): boolean {
  const vercelEnv = env?.vercelEnv === undefined ? (process.env.VERCEL_ENV ?? "") : (env.vercelEnv ?? "");
  const nodeEnv = env?.nodeEnv === undefined ? (process.env.NODE_ENV ?? "") : (env.nodeEnv ?? "");
  if (vercelEnv === "production" || vercelEnv === "preview") return false;
  if (nodeEnv === "production") return false;
  return true;
}

/**
 * Unapproved percentages render only in a local development preview while the public page is off.
 * Production shows them only when PARTNER_COMPENSATION_SCHEDULE_PUBLIC is explicitly true.
 */
export function shouldShowProposedCommissionSchedule(input?: {
  publicPageEnabled?: boolean;
  schedulePublic?: boolean;
  localPreview?: boolean;
}): boolean {
  const schedulePublic = input?.schedulePublic ?? isPartnerCompensationSchedulePublic();
  if (schedulePublic) return true;
  const localPreview = input?.localPreview ?? isLocalCompensationPreview();
  if (!localPreview) return false;
  const publicPageEnabled = input?.publicPageEnabled ?? isPartnerPublicPageEnabled();
  return !publicPageEnabled;
}
