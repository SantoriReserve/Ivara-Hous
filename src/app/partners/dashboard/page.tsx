import Link from "next/link";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import { PartnerMoney } from "@/components/partners/PartnerMoney";
import {
  PARTNER_PRIMARY_LINK_CLASS,
  PartnerPageHeader,
  PartnerPanel,
} from "@/components/partners/PartnerPageHeader";
import { PartnerGuide, type GuideChecklistItem } from "@/components/partners/PartnerGuide";
import { PartnerProgress } from "@/components/partners/PartnerProgress";
import { PartnerStatusBadge } from "@/components/partners/PartnerStatusBadge";
import { ROUTES } from "@/lib/constants";
import {
  getPartnerPayoutStatusLabel,
  isPartnerPayoutsEnabled,
  isPartnerPublicEnrollmentEnabled,
} from "@/lib/partner/partner-config";
import { evaluatePartnerEligibility } from "@/lib/partner/partner-eligibility";
import { getNextPayoutDate } from "@/lib/partner/payout-workflow";
import {
  listAttributionSummaries,
  listOpportunities,
  listPartnerAnnouncements,
  listTravelIntroductions,
} from "@/lib/partner/partner-portal-repository";
import { getEarningsSummary, listPartnerLinks } from "@/lib/partner/partner-repository";
import {
  PARTNER_ONBOARDING_STEP_COUNT,
  getPartnerSession,
  isOnboardingComplete,
  isPartnerRestricted,
} from "@/lib/partner/partner-session";

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default async function PartnerDashboardHomePage() {
  const { partner, user } = await getPartnerSession();
  const restricted = isPartnerRestricted(partner);
  const onboarded = isOnboardingComplete(partner);
  const eligibility = evaluatePartnerEligibility(partner, { emailConfirmed: user.emailConfirmed });
  const nextPayoutDate = getNextPayoutDate().toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

  const [earnings, links, attribution, opportunities, travel, announcements] = await Promise.all([
    getEarningsSummary(partner.id),
    listPartnerLinks(partner.id),
    listAttributionSummaries(partner.id, { limit: 1 }),
    listOpportunities(partner.id, { limit: 200 }),
    listTravelIntroductions(partner.id, { limit: 200 }),
    listPartnerAnnouncements(3),
  ]);

  const pendingCents =
    earnings.directPendingCents +
    earnings.sponsorPendingCents +
    earnings.directApprovedCents +
    earnings.sponsorApprovedCents;
  const payableCents = earnings.directPayableCents + earnings.sponsorPayableCents;
  const paidCents = earnings.directPaidCents + earnings.sponsorPaidCents;
  const totalClicks = links.reduce((sum, link) => sum + link.clickCount, 0);
  // Prefer a human greeting; skip synthetic markers like "[SYNTHETIC]".
  const nameParts = partner.fullName.trim().split(/\s+/).filter(Boolean);
  const firstName =
    nameParts.find((part) => !part.startsWith("[")) || nameParts[0] || "there";
  const step = Math.min(Math.max(partner.onboardingStep, 1), PARTNER_ONBOARDING_STEP_COUNT);
  const guide = (partner.onboardingState.guide ?? {}) as Record<string, unknown>;
  const tourFinished = Boolean(guide.completedAt || guide.skippedAt);
  const checklist: GuideChecklistItem[] = [
    {
      id: "verification",
      label: "Verify your email",
      detail: "Email verification unlocks guided onboarding. Passwords are never emailed.",
      href: ROUTES.partnersVerifyEmail,
      done: user.emailConfirmed,
    },
    {
      id: "onboarding",
      label: "Complete guided onboarding",
      detail: onboarded
        ? "Onboarding is complete. Earning activation remains a separate step."
        : "Finish profile, activities, knowledge check, and agreements.",
      href: ROUTES.partnersOnboarding,
      done: onboarded,
    },
    {
      id: "username",
      label: "Choose your username",
      detail: partner.username
        ? `Your public handle is @${partner.username}.`
        : "A username is the public part of new links. Your partner ID stays the same.",
      href: ROUTES.partnersSettings,
      done: Boolean(partner.username),
    },
    {
      id: "earning",
      label: "Earning eligibility",
      detail: eligibility.digital.eligible
        ? "Live digital-product earning is enabled. Travel and campaign commissions stay separately controlled."
        : eligibility.digital.blockingReasons[0] ??
          "Onboarding complete does not enable earning. Live earning stays closed while financial activation is blocked.",
      href: ROUTES.partnersOffers,
      done: eligibility.digital.eligible,
    },
    {
      id: "link",
      label: "Copy your first link",
      detail: "Copy confirms on the link itself. Only share offers that are available for your account.",
      href: ROUTES.partnersLinks,
      done: Boolean(guide.copiedFirstLinkAt),
    },
    {
      id: "resources",
      label: "Explore approved resources",
      detail: "Use only published materials. Missing files are labeled as not uploaded.",
      href: ROUTES.partnersResources,
      done: Boolean(guide.visitedResourcesAt),
    },
    {
      id: "payouts",
      label: "Payout setup",
      detail: eligibility.payout.eligible
        ? `Payout setup is complete. Configured payout policy date: ${nextPayoutDate}. This is not a guaranteed payment.`
        : eligibility.payout.blockingReasons[0] ?? getPartnerPayoutStatusLabel(),
      href: ROUTES.partnersPayouts,
      done: eligibility.payout.eligible,
    },
  ];
  const actions = [
    {
      title: "Share the Creator Development System",
      body: "Opens the product preview, approved claims, and your tracked plan link.",
      href: eligibility.onboarding.eligible ? `${ROUTES.partnersOffers}#digital_product` : ROUTES.partnersOnboarding,
      eligible: eligibility.digital.eligible
        ? "You can share this after reading the approved claims."
        : eligibility.onboarding.eligible
          ? "Onboarding is complete. Live earning is not enabled while financial activation is blocked."
          : eligibility.onboarding.blockingReasons[0] ?? "Finish onboarding before sharing.",
    },
    {
      title: "Introduce a traveler",
      body: "Shows what the traveler submits, who books, and when a commission could become eligible.",
      href: eligibility.travel.eligible ? `${ROUTES.partnersCustomers}#travel` : ROUTES.partnersOnboarding,
      eligible: eligibility.travel.eligible
        ? "Your travel link records the introduction. You do not book the trip. Travel commissions are not available yet."
        : eligibility.travel.blockingReasons[0] ?? "Finish the remaining requirements before sharing.",
    },
    {
      title: "Start a hospitality opportunity",
      body: "Registers a prospect, checks duplicates, and shows the next action for each status.",
      href: eligibility.campaign.eligible ? `${ROUTES.partnersOpportunities}#register` : ROUTES.partnersOnboarding,
      eligible: eligibility.campaign.eligible
        ? "Ivara Hous qualifies the lead and controls the proposal. Campaign commissions are not available yet."
        : eligibility.campaign.blockingReasons[0] ?? "Finish the remaining requirements before registering a prospect.",
    },
    {
      title: "Invite a partner",
      body: isPartnerPublicEnrollmentEnabled()
        ? "Share how someone can join Ivara Partners. A username can attribute sponsorship when it matches an existing partner."
        : "Explains the private invitation path. A username does not create an account or set sponsorship.",
      href: `${ROUTES.partnersNetwork}#invite`,
      eligible: isPartnerPublicEnrollmentEnabled()
        ? "Self-service registration is open. Invitation codes remain optional."
        : "Founder invitation codes are still required.",
    },
    {
      title: "View earnings and next steps",
      body: "Open a transaction for the base, rate, role, and status. Samples are labeled hypothetical.",
      href: ROUTES.partnersEarnings,
      eligible: payableCents || pendingCents ? "You have recorded commission activity." : "No commissions recorded yet.",
    },
  ];

  return (
    <>
      <PartnerPageHeader
        label="Overview"
        title={`Welcome, ${firstName}`}
        description="Choose an action. Each one opens the workflow, the eligibility rule, and the next step."
        crumbs={[{ href: ROUTES.partnersDashboard, label: "Overview" }]}
      />
      <PartnerGuide
        initialStep={typeof guide.step === "number" ? guide.step : 0}
        showTour={!tourFinished}
        showChecklist={tourFinished && !guide.dismissedChecklistAt}
        checklist={checklist}
        publicEnrollmentOpen={isPartnerPublicEnrollmentEnabled()}
      />

      {partner.accountStatus === "dormant" ? (
        <PartnerPanel title="This account is dormant" className="mb-8">
          <p className="font-sans text-sm leading-relaxed text-gray-mid">
            Dormancy does not delete recorded commissions. Signing in restores the account to its
            earlier working status. Sharing a link or recording another introduction also counts as
            activity.
          </p>
        </PartnerPanel>
      ) : null}

      {restricted ? (
        <PartnerPanel title="Your account is limited" className="mb-8">
          <p className="font-sans text-sm leading-relaxed text-gray-mid">
            {partner.accountStatus === "closed"
              ? "This partner account is closed."
              : "Sharing links and new commissions are paused on this account."}{" "}
            {partner.restrictedReason ? `Reason on file: ${partner.restrictedReason}. ` : ""}
            Your earlier records remain visible. Contact support if you have questions.
          </p>
          <Link href={ROUTES.partnersSupport} className={`mt-5 ${PARTNER_PRIMARY_LINK_CLASS}`}>
            Contact Support
          </Link>
        </PartnerPanel>
      ) : !onboarded ? (
        <PartnerPanel title="Finish onboarding" className="mb-8">
          <p className="mb-6 font-sans text-sm leading-relaxed text-gray-mid">
            Your personal links and customer attribution unlock once you complete the setup steps.
            Everything you&apos;ve entered so far is saved.
          </p>
          <PartnerProgress
            label="Onboarding"
            value={step}
            max={PARTNER_ONBOARDING_STEP_COUNT}
            caption={`Step ${step} of ${PARTNER_ONBOARDING_STEP_COUNT}`}
          />
          <Link href={ROUTES.partnersOnboarding} className={`mt-6 ${PARTNER_PRIMARY_LINK_CLASS}`}>
            Continue Onboarding
          </Link>
        </PartnerPanel>
      ) : null}

      <section aria-labelledby="actions-heading" className="mb-8">
        <h2 id="actions-heading" className="mb-4 font-serif text-2xl font-normal text-black">
          Actions
        </h2>
        <ul className="grid gap-4 lg:grid-cols-2">
          {actions.map((action) => (
            <li key={action.title}>
              <Link
                href={action.href}
                className="block h-full border border-black/10 bg-white p-6 transition-colors hover:border-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                <span className="font-serif text-xl text-black">{action.title}</span>
                <span className="mt-2 block font-sans text-sm leading-relaxed text-gray-mid">{action.body}</span>
                <span className="mt-3 block font-sans text-xs text-black">{action.eligible}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <PartnerPanel title="Account">
          <dl className="space-y-4 font-sans text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-gray-mid">Status</dt>
              <dd>
                <PartnerStatusBadge status={partner.accountStatus} />
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-gray-mid">Sharing links</dt>
              <dd className="text-black">{partner.salesEligible ? "Enabled" : "Not yet enabled"}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-gray-mid">Payouts</dt>
              <dd className="text-black">
                {isPartnerPayoutsEnabled() && partner.payoutEligible ? "Eligible" : "Not enabled"}
              </dd>
            </div>
          </dl>
          <p className="mt-5 font-sans text-xs leading-relaxed text-gray-mid">
            {getPartnerPayoutStatusLabel()}
          </p>
        </PartnerPanel>

        <PartnerPanel title="Commissions">
          <dl className="space-y-4 font-sans text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-gray-mid">Pending review</dt>
              <dd className="font-serif text-xl text-black">
                <PartnerMoney cents={pendingCents} currency={earnings.currency} />
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-gray-mid">Payable</dt>
              <dd className="font-serif text-xl text-black">
                <PartnerMoney cents={payableCents} currency={earnings.currency} />
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-gray-mid">Paid</dt>
              <dd className="font-serif text-xl text-black">
                <PartnerMoney cents={paidCents} currency={earnings.currency} />
              </dd>
            </div>
          </dl>
          <p className="mt-5 font-sans text-xs leading-relaxed text-gray-mid">
            Earnings are not guaranteed.{" "}
            <Link
              href={ROUTES.partnersEarnings}
              className="text-black underline underline-offset-4"
            >
              See how statuses work
            </Link>
            .
          </p>
        </PartnerPanel>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <PartnerPanel title="Link visits" headingLevel={3}>
          <p className="font-serif text-3xl text-black">{totalClicks}</p>
          <p className="mt-2 font-sans text-xs text-gray-mid">
            Total visits across {links.length} {links.length === 1 ? "link" : "links"}.
          </p>
        </PartnerPanel>
        <PartnerPanel title="Customers" headingLevel={3}>
          <p className="font-serif text-3xl text-black">{attribution.totals.purchases}</p>
          <p className="mt-2 font-sans text-xs text-gray-mid">Attributed purchases.</p>
        </PartnerPanel>
        <PartnerPanel title="Introductions" headingLevel={3}>
          <p className="font-serif text-3xl text-black">{opportunities.length + travel.length}</p>
          <p className="mt-2 font-sans text-xs text-gray-mid">
            {travel.length} travel, {opportunities.length} hospitality.
          </p>
        </PartnerPanel>
      </div>

      <section className="mt-12" aria-labelledby="announcements-heading">
        <h2 id="announcements-heading" className="mb-4 font-serif text-2xl font-normal text-black">
          Announcements
        </h2>
        {announcements.length === 0 ? (
          <PartnerEmptyState
            title="Nothing new"
            description="Program updates from Ivara Hous will appear here."
          />
        ) : (
          <ul className="space-y-4">
            {announcements.map((announcement) => (
              <li key={announcement.id} className="border border-black/10 bg-white p-6">
                <p className="font-sans text-xs uppercase tracking-nav text-gray-mid">
                  {formatDate(announcement.publishedAt)}
                </p>
                <h3 className="mt-2 font-serif text-xl font-normal text-black">
                  {announcement.title}
                </h3>
                <p className="mt-2 whitespace-pre-line font-sans text-sm leading-relaxed text-gray-mid">
                  {announcement.body}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

    </>
  );
}
