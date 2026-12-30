import type { Metadata } from "next";
import Link from "next/link";
import { PartnerCommissionList } from "@/components/partners/PartnerCommissionList";
import { PartnerEmptyState } from "@/components/partners/PartnerEmptyState";
import { PartnerMoney } from "@/components/partners/PartnerMoney";
import { PartnerPageHeader, PartnerPanel } from "@/components/partners/PartnerPageHeader";
import { ROUTES } from "@/lib/constants";
import { calculateDigitalCommissionShares } from "@/lib/partner/commission-engine";
import { getCommissionHoldDays } from "@/lib/partner/commission-service";
import {
  getPartnerPayoutStatusLabel,
  isPartnerPayoutsEnabled,
} from "@/lib/partner/partner-config";
import { PARTNER_COMMISSION_DISCLOSURE } from "@/lib/partner/partner-onboarding-content";
import { getActiveCompensationPlan, getEarningsSummary, listCommissions } from "@/lib/partner/partner-repository";
import { getPartnerSession } from "@/lib/partner/partner-session";
import { getNextPayoutDate } from "@/lib/partner/payout-workflow";
import { applyNegativeBalance, isTestMoneyPreviewEnabled } from "@/lib/partner/payout-simulation";
import type { CommissionRole, CommissionStatus } from "@/lib/partner/partner-types";

export const metadata: Metadata = { title: "Earnings" };

const ROLE_LABELS: Record<CommissionRole, string> = {
  direct: "Selling partner",
  sponsor_l1: "Direct sponsor",
  sponsor_l2: "Next sponsor",
};

const NEXT_BY_STATUS: Record<CommissionStatus, string> = {
  pending: "It stays pending through the hold window. A refund can reverse it before it is approved.",
  approved: "Approved and waiting until the payable date.",
  payable: "Ready to be paid when payouts are enabled for this account.",
  payout_initiated: "A payout has been started and is not complete yet.",
  paid: "This commission has been paid.",
  held: "Paused for review. It is not payable while held.",
  reversed: "Removed because the purchase was refunded or cancelled.",
  disputed: "Under dispute. Nothing is paid until the dispute is resolved.",
};

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default async function PartnerEarningsPage() {
  const { partner } = await getPartnerSession();
  const [summary, commissions, plan] = await Promise.all([
    getEarningsSummary(partner.id),
    listCommissions(partner.id, { limit: 100 }),
    getActiveCompensationPlan(),
  ]);
  const hypothetical = plan
    ? calculateDigitalCommissionShares({
        baseAmountCents: 15000,
        plan,
        hasDirectPartner: true,
        hasSponsorL1: true,
        hasSponsorL2: true,
      })
    : null;

  const payableCents = summary.directPayableCents + summary.sponsorPayableCents;
  const net = applyNegativeBalance({
    payableCents,
    clawbackCents: summary.clawbackCents,
  });
  const rows = [
    {
      label: "Pending",
      description: `Recorded from an eligible purchase and held for about ${getCommissionHoldDays()} days in case of a refund.`,
      direct: summary.directPendingCents,
      sponsor: summary.sponsorPendingCents,
    },
    {
      label: "Approved",
      description: "The hold window has passed. This amount is approved and waiting to become payable.",
      direct: summary.directApprovedCents,
      sponsor: summary.sponsorApprovedCents,
    },
    {
      label: "Payable",
      description: "Ready to be paid when payouts are available to you. A payable commission is not a payment.",
      direct: summary.directPayableCents,
      sponsor: summary.sponsorPayableCents,
    },
    {
      label: "Paid",
      description: "Paid after payout details are verified.",
      direct: summary.directPaidCents,
      sponsor: summary.sponsorPaidCents,
    },
  ];

  return (
    <>
      <PartnerPageHeader
        label="Earnings"
        title="Commission statuses"
        description={`Open a transaction to see what generated it, the eligible base, your rate, and what happens next. Configured payout policy date: ${getNextPayoutDate().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })}. This date and the payout threshold are policy settings, not guaranteed payments, while payouts are unavailable.`}
        crumbs={[
          { href: ROUTES.partnersDashboard, label: "Overview" },
          { href: ROUTES.partnersEarnings, label: "Earnings" },
        ]}
      />

      {isTestMoneyPreviewEnabled() ? (
        <div className="mb-8 border border-black bg-black px-6 py-4 font-sans text-sm text-white" role="status">
          Test money preview. Figures on this local environment are not real earnings or payments.
        </div>
      ) : null}

      <PartnerPanel title="Statement" className="mb-8">
        <dl className="space-y-3 font-sans text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-gray-mid">Payable before clawbacks</dt>
            <dd className="text-black">
              <PartnerMoney cents={payableCents} currency={summary.currency} />
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-gray-mid">Clawbacks after payout</dt>
            <dd className="text-black">
              <PartnerMoney cents={summary.clawbackCents} currency={summary.currency} />
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-gray-mid">Net payable</dt>
            <dd className="text-black">
              <PartnerMoney cents={net.payableCents} currency={summary.currency} />
            </dd>
          </div>
          {net.remainingClawbackCents > 0 ? (
            <div className="flex justify-between gap-4">
              <dt className="text-gray-mid">Remaining negative balance</dt>
              <dd className="text-black">
                <PartnerMoney cents={net.remainingClawbackCents} currency={summary.currency} />
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="mt-4 font-sans text-xs leading-relaxed text-gray-mid">
          A refund after payout creates a clawback. The next payable amount is reduced first. Ivara
          does not debit a bank account automatically.
        </p>
      </PartnerPanel>

      {hypothetical && (
        <PartnerPanel title="Hypothetical example" className="mb-8">
          <p className="font-sans text-sm leading-relaxed text-black">
            This is the intended structure on one fully eligible $150 digital-product sale, when a
            selling partner and both sponsors exist. It is not an expected earning, and it is not
            available yet.
          </p>
          <ul className="mt-4 space-y-2 font-sans text-sm text-gray-mid">
            {hypothetical.shares.map((share) => (
              <li key={share.role}>
                {ROLE_LABELS[share.role]}: {share.bps / 100}% ={" "}
                <PartnerMoney cents={share.amountCents} currency={plan?.currency ?? "usd"} />
              </li>
            ))}
          </ul>
          <p className="mt-4 font-sans text-xs text-gray-mid">
            Travel and campaign commissions are not available yet. These percentages do not apply to a trip price or a campaign budget.
          </p>
        </PartnerPanel>
      )}

      <div className="mb-8 border border-black/15 bg-white p-5 sm:p-6" role="note">
        <p className="font-sans text-sm leading-relaxed text-black">{getPartnerPayoutStatusLabel()}</p>
      </div>

      <div className="overflow-x-auto border border-black/10 bg-white">
        <table className="w-full min-w-[34rem] border-collapse text-left font-sans text-sm">
          <caption className="sr-only">Commission totals by status</caption>
          <thead>
            <tr className="border-b border-black/20 text-black">
              <th scope="col" className="px-5 py-3 font-medium">Status</th>
              <th scope="col" className="px-5 py-3 text-right font-medium">Direct</th>
              <th scope="col" className="px-5 py-3 text-right font-medium">Sponsor</th>
              <th scope="col" className="px-5 py-3 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-black/10 align-top">
                <th scope="row" className="px-5 py-4 font-normal text-black">
                  {row.label}
                  <span className="mt-1 block max-w-xs text-xs text-gray-mid">{row.description}</span>
                </th>
                <td className="px-5 py-4 text-right text-gray-mid">
                  <PartnerMoney cents={row.direct} currency={summary.currency} />
                </td>
                <td className="px-5 py-4 text-right text-gray-mid">
                  <PartnerMoney cents={row.sponsor} currency={summary.currency} />
                </td>
                <td className="px-5 py-4 text-right text-black">
                  <PartnerMoney cents={row.direct + row.sponsor} currency={summary.currency} />
                </td>
              </tr>
            ))}
            <tr className="border-b border-black/10 align-top">
              <th scope="row" className="px-5 py-4 font-normal text-black">
                On hold or disputed
                <span className="mt-1 block max-w-xs text-xs text-gray-mid">
                  Under review. Not counted above.
                </span>
              </th>
              <td className="px-5 py-4 text-right text-gray-mid" colSpan={2} />
              <td className="px-5 py-4 text-right text-black">
                <PartnerMoney cents={summary.heldCents} currency={summary.currency} />
              </td>
            </tr>
            <tr className="align-top">
              <th scope="row" className="px-5 py-4 font-normal text-black">
                Reversed
                <span className="mt-1 block max-w-xs text-xs text-gray-mid">
                  Removed because of refunds.
                </span>
              </th>
              <td className="px-5 py-4 text-right text-gray-mid" colSpan={2} />
              <td className="px-5 py-4 text-right text-black">
                <PartnerMoney cents={summary.reversedCents} currency={summary.currency} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <section aria-labelledby="history-heading" className="mt-12">
        <h2 id="history-heading" className="mb-4 font-serif text-2xl font-normal text-black">
          History
        </h2>
        {commissions.length === 0 ? (
          <PartnerEmptyState
            title="No commissions yet"
            description="Commissions appear here when someone you introduced completes an eligible purchase. Registering or inviting partners does not create commissions."
            action={{ href: ROUTES.partnersLinks, label: "View My Links" }}
          />
        ) : (
          <PartnerCommissionList
            rows={commissions.map((commission) => ({
              id: commission.id,
              createdAt: formatDate(commission.createdAt),
              role: commission.role,
              roleLabel: ROLE_LABELS[commission.role],
              baseAmountCents: commission.baseAmountCents,
              bps: commission.bps,
              amountCents: commission.amountCents,
              currency: commission.currency,
              status: commission.status,
              holdReason: commission.holdReason,
              source:
                commission.role === "direct"
                  ? "An eligible digital purchase attributed to your link."
                  : "An eligible digital purchase attributed to a partner you sponsored.",
              next: isPartnerPayoutsEnabled()
                ? NEXT_BY_STATUS[commission.status]
                : `${NEXT_BY_STATUS[commission.status]} Payouts are not available yet.`,
            }))}
          />
        )}
      </section>

      <PartnerPanel title="Please note" className="mt-12">
        <ul className="space-y-3 font-sans text-sm leading-relaxed text-gray-mid">
          <li>— {PARTNER_COMMISSION_DISCLOSURE}</li>
          <li>— Travel and campaign commissions are not available yet. Digital-product percentages do not apply to a trip price or a campaign budget.</li>
          <li>
            — Think a figure is wrong?{" "}
            <Link href={ROUTES.partnersSupport} className="text-black underline underline-offset-4">
              Open a support request
            </Link>
            .
          </li>
        </ul>
      </PartnerPanel>
    </>
  );
}
