import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerShell } from "@/components/partners/PartnerShell";
import { ROUTES } from "@/lib/constants";
import { digitalCdsWorkedExample } from "@/lib/partner/commission-engine";
import { getCommissionHoldDays } from "@/lib/partner/commission-service";
import { toPublicQuestions } from "@/lib/partner/partner-knowledge-check";
import {
  PARTNER_AGREEMENT_VERSIONS,
  getPartnerEnrollmentStatusLabel,
  getPartnerPayoutStatusLabel,
  isPartnerPayoutsEnabled,
} from "@/lib/partner/partner-config";
import { PARTNER_ONBOARDING_STEP_COUNT, getPartnerSession, isOnboardingComplete, isPartnerRestricted } from "@/lib/partner/partner-session";
import { getActiveCompensationPlan, listActiveOffers } from "@/lib/partner/partner-repository";
import { OnboardingFlow, type OnboardingInitial } from "./OnboardingFlow";

export const metadata: Metadata = {
  title: "Onboarding",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PartnerOnboardingPage() {
  const { partner } = await getPartnerSession();

  if (isPartnerRestricted(partner) || isOnboardingComplete(partner)) {
    redirect(ROUTES.partnersDashboard);
  }

  const [offers, plan] = await Promise.all([listActiveOffers(), getActiveCompensationPlan()]);
  const example = digitalCdsWorkedExample();
  const state = partner.onboardingState as Record<string, unknown>;
  const knowledge = (state.knowledgeCheck ?? {}) as { attempts?: number };

  const agreementsAccepted =
    partner.termsVersionAccepted === PARTNER_AGREEMENT_VERSIONS.terms &&
    partner.privacyVersionAccepted === PARTNER_AGREEMENT_VERSIONS.privacy &&
    partner.marketingRulesVersionAccepted === PARTNER_AGREEMENT_VERSIONS.marketingRules;

  const initial: OnboardingInitial = {
    step: Math.min(Math.max(partner.onboardingStep, 1), PARTNER_ONBOARDING_STEP_COUNT),
    fullName: partner.fullName,
    timezone: partner.timezone,
    countryCode: partner.countryCode ?? "",
    activities: partner.intendedActivities,
    channels: partner.marketingChannels,
    offersAck: Boolean(state.offersAcknowledgedAt),
    scenariosAck: Boolean(state.scenariosAcknowledgedAt),
    compensationAck: Boolean(state.compensationAcknowledgedAt),
    payoutAck: Boolean(state.payoutNoticeAcknowledgedAt),
    knowledgePassed: Boolean(partner.knowledgeCheckPassedAt),
    knowledgeAttempts: knowledge.attempts ?? 0,
    agreementsAccepted,
  };

  return (
    <PartnerShell partner={partner} showNav={false}>
      <OnboardingFlow
        initial={initial}
        offers={offers.map((offer) => ({
          id: offer.id,
          title: offer.title,
          shortDescription: offer.shortDescription,
          priceLabel: offer.priceLabel,
          deliverables: offer.deliverables,
          approvedClaims: offer.approvedClaims,
          restrictions: offer.restrictions,
          commissionsEnabled: offer.commissionsEnabled,
        }))}
        questions={toPublicQuestions()}
        example={{
          baseAmountCents: 15000,
          currency: "usd",
          shares: example.shares.map(({ role, bps, amountCents }) => ({ role, bps, amountCents })),
          companyRetainedCents: example.companyRetainedCents,
          holdDays: getCommissionHoldDays(),
          planName: plan?.name ?? null,
        }}
        agreementVersions={{ ...PARTNER_AGREEMENT_VERSIONS }}
        enrollmentLabel={getPartnerEnrollmentStatusLabel()}
        payoutLabel={getPartnerPayoutStatusLabel()}
        payoutsEnabled={isPartnerPayoutsEnabled()}
      />
    </PartnerShell>
  );
}
