import { redirect } from "next/navigation";
import type { AuthUser } from "@/lib/auth/require-user";
import { getCurrentUser } from "@/lib/auth/require-user";
import { ROUTES } from "@/lib/constants";
import { isPartnerPlatformEnabled } from "@/lib/partner/partner-config";
import { applyAutomaticPartnerEligibility } from "@/lib/partner/partner-eligibility-apply";
import { getPartnerByUserId } from "@/lib/partner/partner-repository";
import type { PartnerRecord } from "@/lib/partner/partner-types";

export type PartnerSession = {
  user: AuthUser;
  partner: PartnerRecord;
};

export async function getPartnerForUser(userId: string): Promise<PartnerRecord | null> {
  return getPartnerByUserId(userId);
}

export async function requirePartnerUser(): Promise<AuthUser> {
  if (!isPartnerPlatformEnabled()) {
    redirect(ROUTES.home);
  }

  const user = await getCurrentUser();
  if (!user) {
    redirect(ROUTES.partnersLogin);
  }
  if (!user.emailConfirmed) {
    redirect(ROUTES.partnersVerifyEmail);
  }

  return user;
}

/** Signed-in user who already has a partners row; otherwise sent to registration. */
export async function requirePartnerRecord(): Promise<PartnerSession> {
  const user = await requirePartnerUser();
  const partner = await getPartnerForUser(user.id);
  if (!partner) {
    redirect(ROUTES.partnersRegister);
  }

  const activated = await applyAutomaticPartnerEligibility(partner, {
    emailConfirmed: user.emailConfirmed,
  }).catch(() => partner);

  return { user, partner: activated };
}

/**
 * Gate for sales pages (offers, links, customers, etc.).
 * Restricted/closed partners land on the dashboard; unqualified partners finish onboarding.
 */
export async function requireQualifiedPartner(): Promise<PartnerSession> {
  const session = await requirePartnerRecord();
  const { partner } = session;

  if (partner.accountStatus === "restricted" || partner.accountStatus === "closed") {
    redirect(ROUTES.partnersDashboard);
  }

  if (!partner.salesEligible) {
    redirect(ROUTES.partnersOnboarding);
  }

  return session;
}
