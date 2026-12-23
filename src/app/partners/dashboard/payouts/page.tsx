import type { Metadata } from "next";
import Link from "next/link";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import { PartnerTestMoneyPreviewForm } from "@/components/partners/PartnerTestMoneyPreviewForm";
import { PartnerMoney } from "@/components/partners/PartnerMoney";
import { PartnerPageHeader, PartnerPanel } from "@/components/partners/PartnerPageHeader";
import { PartnerStatusBadge, humanizeStatus } from "@/components/partners/PartnerStatusBadge";
import { ROUTES } from "@/lib/constants";
import {
  getPartnerMinPayoutCents,
  getPartnerPayoutStatusLabel,
  isPartnerPayoutsEnabled,
} from "@/lib/partner/partner-config";
import { listPartnerPayoutItems } from "@/lib/partner/partner-portal-repository";
import { getEarningsSummary } from "@/lib/partner/partner-repository";
import { evaluatePayoutEligibility } from "@/lib/partner/partner-eligibility";
import { getPartnerProviderAcceptance } from "@/lib/partner/partner-provider-acceptance";
import { getPartnerSession } from "@/lib/partner/partner-session";
import { getNextPayoutDate } from "@/lib/partner/payout-workflow";
import { applyNegativeBalance, isTestMoneyPreviewEnabled } from "@/lib/partner/payout-simulation";

export const metadata: Metadata = { title: "Payouts" };

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default async function PartnerPayoutsPage() {
  const { partner, user } = await getPartnerSession();
  const payoutsEnabled = isPartnerPayoutsEnabled();
  const acceptance = getPartnerProviderAcceptance();
  const payoutEligibility = evaluatePayoutEligibility(partner, {
    emailConfirmed: user.emailConfirmed,
  });
  const nextPayoutDate = getNextPayoutDate().toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const [summary, items] = await Promise.all([
    getEarningsSummary(partner.id),
    listPartnerPayoutItems(partner.id),
  ]);
  const payableCents = summary.directPayableCents + summary.sponsorPayableCents;
  const net = applyNegativeBalance({
    payableCents,
    clawbackCents: summary.clawbackCents,
  });

  return (
    <>
      <PartnerPageHeader
        label="Payouts"
        title="Payout availability"
        description="Commissions are recorded from the start. A recorded commission is not a payment. Money is sent only after payouts are available and your payout details are verified."
      />

      {isTestMoneyPreviewEnabled() ? (
        <div className="mb-8 border border-black bg-black px-6 py-4 font-sans text-sm text-white" role="status">
          Test money preview. This local environment does not move real money, charge a card, or
          pay a bank.
        </div>
      ) : null}

      {isTestMoneyPreviewEnabled() && partner.isTestAccount && partner.username?.startsWith("preview-") ? (
        <PartnerPanel title="Test-money payout preview" className="mb-8">
          <PartnerTestMoneyPreviewForm />
        </PartnerPanel>
      ) : null}

      <PartnerPanel title="Payout account" className="mb-8">
        <p className="font-sans text-sm leading-relaxed text-gray-mid">
          Bank details and identity documents are collected only inside the selected payout
          provider’s own onboarding. Ivara does not store those documents in a homemade form.
        </p>
        <ol className="mt-4 space-y-2 font-sans text-sm leading-relaxed text-gray-mid">
          <li>1. Choose a payout provider that has accepted this partner model in writing.</li>
          <li>2. Open that provider’s hosted identity and payout-account onboarding.</li>
          <li>3. Ivara stores only the provider account reference and verification status.</li>
          <li>4. Payouts stay unavailable until the provider confirms the account.</li>
        </ol>
        <p className="mt-3 font-sans text-sm text-black">
          {acceptance.payoutsAccepted
            ? "Provider onboarding can be connected after the accepted adapter is integrated."
            : "No payout provider is selected. Account connection stays unavailable."}
        </p>
      </PartnerPanel>

      <div className="mb-8 border border-black/15 bg-white p-6 sm:p-8" role="note">
        <h2 className="font-serif text-xl font-normal text-black">Current status</h2>
        <p className="mt-3 font-sans text-sm leading-relaxed text-gray-mid">
          {getPartnerPayoutStatusLabel()}
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <PartnerPanel title="Your payout setup">
          <dl className="space-y-4 font-sans text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-gray-mid">Payout method</dt>
              <dd className="text-black">
                {payoutsEnabled ? (partner.payoutProvider ?? "Not set up") : "Not available yet"}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-gray-mid">Verification</dt>
              <dd>
                <PartnerStatusBadge
                  status={partner.payoutVerificationStatus}
                  label={humanizeStatus(partner.payoutVerificationStatus)}
                />
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-gray-mid">Eligible for payout</dt>
              <dd className="text-black">{payoutsEnabled && partner.payoutEligible ? "Yes" : "Not yet"}</dd>
            </div>
          </dl>
          <p className="mt-5 font-sans text-xs leading-relaxed text-gray-mid">
            Configured payout policy date: {nextPayoutDate}. Configured minimum threshold:{" "}
            <PartnerMoney cents={getPartnerMinPayoutCents()} currency={summary.currency} />.
            These are policy settings, not guaranteed payments, while payouts are unavailable.{" "}
            {acceptance.payoutsReason}
          </p>
          {payoutEligibility.blockingReasons.length > 0 && (
            <ul className="mt-4 space-y-2 font-sans text-sm text-gray-mid">
              {payoutEligibility.requirements
                .filter((item) => !item.met)
                .map((item) => (
                  <li key={item.id}>
                    {item.label}: {item.action}
                  </li>
                ))}
            </ul>
          )}
          {!payoutsEnabled && (
            <p className="mt-5 font-sans text-xs leading-relaxed text-gray-mid">
              If a payout later fails, the amount returns to payable and this page will show the
              recovery step. A submitted payout is not marked paid until the provider confirms it.
            </p>
          )}
        </PartnerPanel>

        <PartnerPanel title="Balance">
          <dl className="space-y-4 font-sans text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-gray-mid">Payable commissions</dt>
              <dd className="font-serif text-xl text-black">
                <PartnerMoney cents={payableCents} currency={summary.currency} />
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-gray-mid">Clawbacks</dt>
              <dd className="text-black">
                <PartnerMoney cents={summary.clawbackCents} currency={summary.currency} />
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-gray-mid">Net payable</dt>
              <dd className="text-black">
                <PartnerMoney cents={net.payableCents} currency={summary.currency} />
              </dd>
            </div>
            {net.remainingClawbackCents > 0 ? (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-gray-mid">Negative balance</dt>
                <dd className="text-black">
                  <PartnerMoney cents={net.remainingClawbackCents} currency={summary.currency} />
                </dd>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-gray-mid">Configured minimum threshold</dt>
              <dd className="text-black">
                <PartnerMoney cents={getPartnerMinPayoutCents()} currency={summary.currency} />
              </dd>
            </div>
          </dl>
          <p className="mt-5 font-sans text-xs leading-relaxed text-gray-mid">
            Payable does not mean paid. See{" "}
            <Link href={ROUTES.partnersEarnings} className="text-black underline underline-offset-4">
              Earnings
            </Link>{" "}
            for the full breakdown.
          </p>
        </PartnerPanel>
      </div>

      <section aria-labelledby="payout-history" className="mt-12">
        <h2 id="payout-history" className="mb-4 font-serif text-2xl font-normal text-black">
          Payout history
        </h2>
        {items.length === 0 ? (
          <PartnerEmptyState
            title="No payouts yet"
            description="Completed and pending payouts will be listed here once payouts are enabled."
          />
        ) : (
          <div className="overflow-x-auto border border-black/10 bg-white">
            <table className="w-full min-w-[28rem] border-collapse text-left font-sans text-sm">
              <caption className="sr-only">Payout history</caption>
              <thead>
                <tr className="border-b border-black/20 text-black">
                  <th scope="col" className="px-5 py-3 font-medium">Date</th>
                  <th scope="col" className="px-5 py-3 text-right font-medium">Amount</th>
                  <th scope="col" className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-b border-black/10">
                    <td className="px-5 py-4 text-gray-mid">{formatDate(item.createdAt)}</td>
                    <td className="px-5 py-4 text-right text-black">
                      <PartnerMoney cents={item.amountCents} currency={item.currency} />
                    </td>
                    <td className="px-5 py-4">
                      <PartnerStatusBadge status={item.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
