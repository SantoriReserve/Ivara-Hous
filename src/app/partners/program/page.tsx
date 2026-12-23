import type { Metadata } from "next";
import Link from "next/link";
import { PartnerProgramFaqList } from "@/components/partners/program/PartnerProgramFaq";
import { PageHero } from "@/components/layout/PageHero";
import { LuxuryImage } from "@/components/ui/LuxuryImage";
import { Button } from "@/components/ui/Button";
import { ROUTES, SITE_NAME } from "@/lib/constants";
import {
  getPartnerDormancyDays,
  getPartnerMinPayoutCents,
  isPartnerCampaignCommissionsEnabled,
  isPartnerPayoutsEnabled,
  isPartnerPublicEnrollmentEnabled,
  isPartnerPublicPageEnabled,
  isPartnerTravelCommissionsEnabled,
} from "@/lib/partner/partner-config";
import {
  PARTNER_PROGRAM_FAQ_CATEGORIES,
  buildPartnerProgramFaqs,
} from "@/lib/partner/partner-program-content";
import { getPublishedPartnerProgramCta } from "@/lib/partner/partner-program";
import { USERNAME_MAX, USERNAME_MIN } from "@/lib/partner/partner-username";
import { SERVICE_IMAGES, SITE_IMAGES } from "@/lib/images";
import {
  CREATOR_DEVELOPMENT_PLAN_PRICE_LABEL,
  CREATOR_DEVELOPMENT_PLAN_PRODUCT,
} from "@/lib/stripe-product";

const REFERRAL_WINDOW_DAYS = 30;

const INCLUDED = [
  "Personalized 40-Day Creator Development Dashboard",
  "Daily action plan customized from the creator’s assessment",
  "Content strategy, calendar, and content ideas",
  "Portfolio development roadmap",
  "Hospitality outreach recommendations, templates, and pitch resources",
  "Progress tracking and recommended next actions",
  "A plan copy delivered by email",
  "Access after purchase",
];

const STEPS = [
  {
    title: "Join Ivara Partners",
    body: "Create your account with your name, email, location, channels, and the introductions you want to make. Joining does not activate commission earning.",
  },
  {
    title: "Verify your email and complete onboarding",
    body: "After email verification, onboarding is a guided sequence: profile, country, intended activities, offers, practice conversations, a knowledge check, compensation review, agreements, and payout status.",
  },
  {
    title: "Choose a username and explore partner tools",
    body: "A username becomes the public part of new links. Your dashboard shows remaining steps for earning eligibility and payout setup as separate checklist items.",
  },
  {
    title: "Use eligible offers and approved resources",
    body: "When an earning activity is available for your account, the dashboard shows that offer’s description and the written materials Ivara has published for partners.",
  },
  {
    title: "Introduce customers or qualified opportunities",
    body: "Share a purchase link, a travel inquiry, or a hospitality opportunity only when that activity is enabled for your account. Ivara handles the product, booking conversation, or proposal.",
  },
  {
    title: "Track activity and eligible commissions",
    body: "The account shows introduction activity, network totals without other people’s private details, and commission status in plain language when commissions are recorded.",
  },
  {
    title: "Receive a payout only when the conditions are met",
    body: "A commission can become payable after the hold, and only if the sale is not refunded or disputed. A recorded commission is not a payment. Payouts are sent only after eligibility is confirmed.",
  },
];

function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export async function generateMetadata(): Promise<Metadata> {
  const published = isPartnerPublicPageEnabled();
  return {
    title: { absolute: `Ivara Partner Program | ${SITE_NAME}` },
    description:
      "The Ivara Partner Program lets eligible independent partners introduce customers to Ivara Hous creator-development products, travel services, and hospitality opportunities.",
    robots: published
      ? { index: true, follow: true }
      : { index: false, follow: false, nocache: true },
  };
}

export default async function PartnerProgramPage() {
  const enrollmentOpen = isPartnerPublicEnrollmentEnabled();
  const travelCommissions = isPartnerTravelCommissionsEnabled();
  const campaignCommissions = isPartnerCampaignCommissionsEnabled();
  const payoutsEnabled = isPartnerPayoutsEnabled();
  const cta = getPublishedPartnerProgramCta();
  const holdDays = 30;
  const dormancyDays = getPartnerDormancyDays();
  const minPayoutLabel = formatUsd(getPartnerMinPayoutCents());
  const faqs = buildPartnerProgramFaqs({
    priceLabel: CREATOR_DEVELOPMENT_PLAN_PRICE_LABEL,
    holdDays,
    dormancyDays,
    minPayoutLabel,
    referralWindowDays: REFERRAL_WINDOW_DAYS,
    usernameMin: USERNAME_MIN,
    usernameMax: USERNAME_MAX,
    travelCommissions,
    campaignCommissions,
    payoutsEnabled,
    enrollmentOpen,
    showSchedule: false,
  });

  return (
    <>
      <PageHero
        label="Ivara Partner Program"
        title="Build connections. Introduce opportunities. Grow with Ivara Hous."
        description="Connect customers with Ivara Hous’s creator-development, travel, and hospitality services. Access personalized referral tools, introduce opportunities, and build relationships through the Ivara Partner Program."
      >
        <ProgramCta cta={cta} />
      </PageHero>

      <section className="border-b border-black/10 py-section sm:py-section-md">
        <div className="luxury-container grid gap-12 lg:grid-cols-[1.2fr_0.8fr] lg:gap-20">
          <div>
            <p className="luxury-label">Who provides the service</p>
            <h2 className="luxury-heading mt-5 text-3xl sm:text-4xl">Ivara Hous delivers the work.</h2>
            <div className="mt-8 space-y-6">
              <p className="luxury-body-lg">
                Ivara Hous is the provider responsible for its products and service delivery. Partners
                introduce people and organizations. Ivara handles checkout, customer access, travel
                coordination, proposals, contracts, and fulfillment.
              </p>
              <p className="luxury-body-lg">
                Partners can promote the offers Ivara already publishes and can originate a new
                customer or hospitality relationship. Participation does not provide equity,
                employment, travel-agent credentials, guaranteed clients, or guaranteed income.
              </p>
              <p className="luxury-body">
                The work takes outreach, a clear explanation, and demand from the person you
                introduce. Effort is required. It is not a promise of earnings, free travel, or
                financial independence.
              </p>
            </div>
          </div>
          <aside className="border border-black/10 bg-gray-light p-8 sm:p-10">
            <p className="luxury-label">Membership</p>
            <p className="mt-5 font-serif text-3xl font-normal tracking-tight text-black">No annual fee</p>
            <p className="luxury-body mt-4">
              Membership is free. There is no annual fee and no required product purchase. Joining does not activate commission earning.
            </p>
            <p className="mt-6 font-sans text-sm leading-relaxed text-gray-mid">
              {payoutsEnabled
                ? "Payouts are sent only after eligibility and payout details are confirmed."
                : "A recorded commission is not a payment. Payouts are sent only after eligibility is confirmed."}
            </p>
          </aside>
        </div>
      </section>

      <section className="py-section sm:py-section-md lg:py-section-lg" aria-labelledby="offers-heading">
        <div className="luxury-container">
          <p className="luxury-label">Three ways to introduce</p>
          <h2 id="offers-heading" className="luxury-heading mt-5 max-w-3xl text-4xl sm:text-5xl">
            What partners can actually offer
          </h2>
          <div className="mt-14 grid gap-8 lg:grid-cols-3">
            <article className="flex flex-col border border-black/10 bg-white">
              <LuxuryImage image={SERVICE_IMAGES["creator-development"]} aspectRatio="video" />
              <div className="flex flex-1 flex-col p-7 sm:p-8">
                <p className="luxury-label">Creator Development System</p>
                <h3 className="mt-4 font-serif text-3xl font-normal tracking-tight">
                  {CREATOR_DEVELOPMENT_PLAN_PRODUCT.name}
                </h3>
                <p className="mt-4 font-serif text-3xl">{CREATOR_DEVELOPMENT_PLAN_PRICE_LABEL}</p>
                <p className="luxury-body mt-5">
                  A digital product that helps a creator prepare for luxury hospitality partnerships.
                  It is not a guaranteed route to a paid campaign, a collaboration, or a hosted stay.
                </p>
                <ul className="mt-6 space-y-3">
                  {INCLUDED.map((item) => (
                    <li key={item} className="flex gap-3 font-sans text-sm leading-relaxed text-black">
                      <span className="mt-2 h-px w-4 shrink-0 bg-black" />
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="luxury-body mt-6">
                  Partners share a personalized purchase link. Ivara handles checkout, account access,
                  and customer support. A commission depends on an eligible completed purchase and on
                  the refund and payment rules. Results vary by the creator’s effort and market fit.
                </p>
                <Link href={ROUTES.creatorDevelopmentPlan} className="mt-6 font-sans text-sm text-black underline underline-offset-4">
                  Read the product page
                </Link>
              </div>
            </article>

            <article className="flex flex-col border border-black/10 bg-white">
              <LuxuryImage image={SITE_IMAGES.travelCoordination} aspectRatio="video" />
              <div className="flex flex-1 flex-col p-7 sm:p-8">
                <p className="luxury-label">Travel introductions</p>
                <h3 className="mt-4 font-serif text-3xl font-normal tracking-tight">Luxury Travel Introduction</h3>
                <p className="mt-4 font-sans text-sm text-black">
                  {travelCommissions
                    ? "Travel commissions follow the confirmed arrangement for that booking."
                    : "Commission terms are confirmed before earning activities begin."}
                </p>
                <p className="luxury-body mt-5">
                  A partner introduces a traveler with a personalized inquiry link. The traveler
                  submits trip requirements. Ivara’s authorized booking operation handles options,
                  bookings, and service.
                </p>
                <p className="luxury-body mt-5">
                  Joining does not provide booking-system access or travel-agent status. Partners do
                  not quote supplier prices or book the trip themselves.
                </p>
                <p className="luxury-body mt-5">
                  {travelCommissions
                    ? "A travel commission is available only under the arrangement Ivara has confirmed for that booking."
                    : "An introduction does not by itself create a commission. Eligible commission terms are provided before earning activities begin."}
                </p>
              </div>
            </article>

            <article className="flex flex-col border border-black/10 bg-white">
              <LuxuryImage image={SERVICE_IMAGES["creator-partnership-management"]} aspectRatio="video" />
              <div className="flex flex-1 flex-col p-7 sm:p-8">
                <p className="luxury-label">Hospitality and creator campaigns</p>
                <h3 className="mt-4 font-serif text-3xl font-normal tracking-tight">
                  Hospitality & Creator Campaign Development
                </h3>
                <p className="mt-4 font-sans text-sm text-black">
                  {campaignCommissions
                    ? "Campaign commissions follow an approved project."
                    : "Commission terms are confirmed before earning activities begin."}
                </p>
                <p className="luxury-body mt-5">
                  A partner identifies a suitable hotel or brand and introduces Ivara’s services. The
                  partner may research the prospect, use approved outreach, and submit a qualified
                  opportunity.
                </p>
                <p className="luxury-body mt-5">
                  Ivara confirms creator availability, approves the proposal and contract, and
                  coordinates fulfillment. Ivara chooses and pays the creators.
                </p>
                <p className="luxury-body mt-5">
                  If a project is approved, partner compensation is based on Ivara’s agency-fee
                  arrangement. It excludes creator compensation and other pass-through budgets.
                  {campaignCommissions
                    ? " The commission exists only for that approved arrangement."
                    : " An introduction does not by itself create a commission. Eligible commission terms are provided before earning activities begin."}
                </p>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="border-y border-black/10 bg-gray-light py-section sm:py-section-md" aria-labelledby="how-heading">
        <div className="luxury-container">
          <p className="luxury-label">How it works</p>
          <h2 id="how-heading" className="luxury-heading mt-5 max-w-3xl text-4xl sm:text-5xl">
            From registration to a reviewed commission
          </h2>
          <ol className="mt-14 grid gap-8 md:grid-cols-2">
            {STEPS.map((step, index) => (
              <li key={step.title} className="border border-black/10 bg-white p-7 sm:p-8">
                <p className="luxury-label">{String(index + 1).padStart(2, "0")}</p>
                <h3 className="mt-4 font-serif text-2xl font-normal tracking-tight">{step.title}</h3>
                <p className="luxury-body mt-4">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="py-section sm:py-section-md lg:py-section-lg" aria-labelledby="compensation-heading">
        <div className="luxury-container grid gap-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
          <div>
            <p className="luxury-label">Compensation</p>
            <h2 id="compensation-heading" className="luxury-heading mt-5 text-4xl sm:text-5xl">
              Direct sales and sponsor sales are different
            </h2>
            <div className="mt-8 space-y-6">
              <p className="luxury-body-lg">
                Eligible commission terms are provided before earning activities are activated.
                Commissions arise from qualifying customer sales. Joining or recruiting alone does
                not generate a payment, and recruiting is optional. Earnings are not guaranteed.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-black/10 bg-black py-section text-white sm:py-section-md" aria-labelledby="account-heading">
        <div className="luxury-container grid gap-14 lg:grid-cols-2 lg:gap-20">
          <div>
            <p className="luxury-label text-white/45">Inside a partner account</p>
            <h2 id="account-heading" className="mt-5 font-serif text-4xl font-normal tracking-tight sm:text-5xl">
              Inside your partner dashboard
            </h2>
            <ul className="mt-8 space-y-4">
              {[
                "Personalized username links for the plan, travel inquiry, and hospitality opportunity",
                "Guided onboarding, including a knowledge check and agreement acceptance",
                "Separate checklist items for verification, onboarding, earning eligibility, and payout setup",
                "Offer descriptions and approved written resources when those activities are available",
                "Tracking for customer introductions and submitted opportunities",
                "Network totals that omit other partners’ names, emails, and customers",
                "Commission statements with a plain-language status for each record",
                "Support requests reviewed by Ivara Hous",
              ].map((item) => (
                <li key={item} className="flex gap-4 font-sans text-sm leading-relaxed text-white/80">
                  <span className="mt-2 h-px w-5 shrink-0 bg-white" />
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-8 font-sans text-sm leading-relaxed text-white/60">
              Creating an account opens exploration and onboarding. It does not activate unsupported
              earning activities or payouts. A recorded commission is not a payment.
            </p>
          </div>
          <figure className="border border-white/15 p-6 sm:p-8">
            <figcaption className="flex items-center justify-between gap-4">
              <span className="font-serif text-2xl">Account preview</span>
              <span className="border border-white/30 px-3 py-1 font-sans text-[10px] uppercase tracking-nav text-white/70">
                Demonstration
              </span>
            </figcaption>
            <p className="mt-4 font-sans text-xs leading-relaxed text-white/55">
              Sample layout only. These rows are not an account, a balance, or a customer.
            </p>
            <dl className="mt-8 space-y-5 font-sans text-sm">
              <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
                <dt className="text-white/55">Public handle</dt>
                <dd>example-partner</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
                <dt className="text-white/55">Creator plan link</dt>
                <dd className="text-right">Shown after a username is saved</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
                <dt className="text-white/55">Commission status</dt>
                <dd>Pending, then reviewed</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-white/55">Displayed money</dt>
                <dd>{formatUsd(0)}</dd>
              </div>
            </dl>
          </figure>
        </div>
      </section>

      <section className="py-section sm:py-section-md" aria-labelledby="fit-heading">
        <div className="luxury-container grid gap-12 lg:grid-cols-2 lg:gap-20">
          <div>
            <p className="luxury-label">Who it may suit</p>
            <h2 id="fit-heading" className="luxury-heading mt-5 text-4xl sm:text-5xl">
              People who like making a careful introduction
            </h2>
            <p className="luxury-body-lg mt-8">
              The program may suit someone interested in creator development, hospitality, and
              relationship-building. A large audience is not required. Ivara has not published
              participant results, and this page makes no success claim.
            </p>
          </div>
          <div>
            <h3 className="font-serif text-2xl font-normal">What Ivara expects</h3>
            <ul className="mt-6 space-y-4">
              {[
                "Understand the offer before you share it.",
                "Use accurate, approved marketing and disclose that a commission may be paid.",
                "Respect consent and privacy. Do not collect customer details outside Ivara’s forms.",
                "Do not send unsolicited bulk messages.",
                "Do not promise creator participation, hotel perks, results, or contract terms.",
              ].map((item) => (
                <li key={item} className="flex gap-4 font-sans text-sm leading-relaxed text-black">
                  <span className="mt-2 h-px w-5 shrink-0 bg-black" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="border-t border-black/10 py-section sm:py-section-md" aria-labelledby="faq-heading">
        <div className="luxury-container">
          <p className="luxury-label">Questions</p>
          <h2 id="faq-heading" className="luxury-heading mt-5 text-4xl sm:text-5xl">
            Answers from the current program
          </h2>
          <p className="luxury-body mt-6 max-w-3xl">
            Every answer starts open. Search or choose a category to narrow the list.
          </p>
          <div className="mt-12">
            <PartnerProgramFaqList items={faqs} categories={PARTNER_PROGRAM_FAQ_CATEGORIES} />
          </div>
        </div>
      </section>

      <section className="bg-black py-section text-white sm:py-section-md">
        <div className="luxury-container flex flex-col items-start justify-between gap-10 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="luxury-label text-white/45">Next step</p>
            <h2 className="mt-5 font-serif text-4xl font-normal tracking-tight sm:text-5xl">{cta.status}</h2>
            <p className="mt-6 font-sans text-sm leading-relaxed text-white/65">
              Joining Ivara Partners does not activate commission earning. Participation and payout
              eligibility must be confirmed before earning activities begin. Existing partners can sign in.
            </p>
          </div>
          <ProgramCta cta={cta} dark />
        </div>
      </section>
    </>
  );
}

function ProgramCta({
  cta,
  dark = false,
}: {
  cta: ReturnType<typeof getPublishedPartnerProgramCta>;
  dark?: boolean;
}) {
  return (
    <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
      <Button href={cta.primaryHref} variant={dark ? "secondary" : "primary"} size="md">
        {cta.primaryLabel}
      </Button>
      {dark ? (
        <Link href={cta.secondaryHref} className="font-sans text-sm text-white underline underline-offset-4">
          {cta.secondaryLabel}
        </Link>
      ) : (
        <Button href={cta.secondaryHref} variant="outline" size="md">
          {cta.secondaryLabel}
        </Button>
      )}
    </div>
  );
}
