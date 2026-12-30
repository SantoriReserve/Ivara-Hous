import {
  getPartnerAttributedPaymentsStatusLabel,
  getPartnerDormancyDays,
  getPartnerEnrollmentStatusLabel,
  getPartnerMinPayoutCents,
  getPartnerOpportunityOwnershipDays,
  getPartnerPayoutStatusLabel,
  getStripeSecretKeyMode,
  isPartnerAttributedLivePaymentsEnabled,
  isPartnerAttributedTestPaymentsEnabled,
  isPartnerCampaignCommissionsEnabled,
  isPartnerDigitalCommissionsEnabled,
  isPartnerInvitationRequired,
  isPartnerMarketingCampaignsEnabled,
  isPartnerPayoutsEnabled,
  isPartnerPlatformEnabled,
  isPartnerPublicEnrollmentEnabled,
  isPartnerSponsorCommissionsEnabled,
  isPartnerTravelCommissionsEnabled,
} from "@/lib/partner/partner-config";
import { getCommissionHoldDays } from "@/lib/partner/commission-service";
import { formatCurrency } from "@/lib/admin/admin-format";
import { getPayoutAdapter } from "@/lib/partner/payout-adapter";
import { StatusPill } from "@/components/admin/partners/partner-admin-ui";

type Flag = { env: string; label: string; on: boolean; note?: string };

/** Read-only view of environment-driven feature flags. Change them in the hosting env, not here. */
export function PartnerFeatureFlags() {
  const adapter = getPayoutAdapter();

  const flags: Flag[] = [
    { env: "PARTNER_PLATFORM_ENABLED", label: "Platform", on: isPartnerPlatformEnabled() },
    {
      env: "PARTNER_PUBLIC_ENROLLMENT_ENABLED",
      label: "Public enrollment",
      on: isPartnerPublicEnrollmentEnabled(),
      note: getPartnerEnrollmentStatusLabel(),
    },
    {
      env: "PARTNER_INVITATION_REQUIRED",
      label: "Invitation required",
      on: isPartnerInvitationRequired(),
    },
    {
      env: "PARTNER_DIGITAL_COMMISSIONS_ENABLED",
      label: "Digital commissions (ledger)",
      on: isPartnerDigitalCommissionsEnabled(),
      note: "Accrual only — separate from payment processing and bank payouts.",
    },
    {
      env: "PARTNER_SPONSOR_COMMISSIONS_ENABLED",
      label: "Sponsor commissions (L1/L2)",
      on: isPartnerSponsorCommissionsEnabled(),
      note: "Server-enforced. When off, only direct-seller allocations are created.",
    },
    {
      env: "PARTNER_ATTRIBUTED_TEST_PAYMENTS_ENABLED",
      label: "Attributed test payments",
      on: isPartnerAttributedTestPaymentsEnabled(),
      note: getPartnerAttributedPaymentsStatusLabel(),
    },
    {
      env: "PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED",
      label: "Attributed live payments",
      on: isPartnerAttributedLivePaymentsEnabled(),
      note: `Stripe key mode: ${getStripeSecretKeyMode()}. Live attributed checkout stays off until explicitly enabled.`,
    },
    {
      env: "PARTNER_TRAVEL_COMMISSIONS_ENABLED",
      label: "Travel commissions",
      on: isPartnerTravelCommissionsEnabled(),
    },
    {
      env: "PARTNER_CAMPAIGN_COMMISSIONS_ENABLED",
      label: "Campaign commissions",
      on: isPartnerCampaignCommissionsEnabled(),
    },
    {
      env: "PARTNER_MARKETING_CAMPAIGNS_ENABLED",
      label: "Marketing campaigns",
      on: isPartnerMarketingCampaignsEnabled(),
    },
    {
      env: "PARTNER_PAYOUTS_ENABLED",
      label: "Live bank payouts",
      on: isPartnerPayoutsEnabled(),
      note: `${getPartnerPayoutStatusLabel()} Adapter: ${adapter.id}.`,
    },
  ];

  return (
    <section className="space-y-4 border border-black/10 p-6" aria-labelledby="partner-flags">
      <div>
        <h3 id="partner-flags" className="font-serif text-2xl text-black">
          Feature controls
        </h3>
        <p className="mt-1 font-sans text-xs text-gray-mid">
          Read-only. These are environment flags; change them in your hosting environment and
          redeploy.
        </p>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {flags.map((flag) => (
          <li key={flag.env} className="border border-black/10 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-sans text-sm text-black">{flag.label}</p>
              <StatusPill label={flag.on ? "on" : "off"} tone={flag.on ? "good" : "neutral"} />
            </div>
            <p className="mt-1 font-mono text-[10px] text-gray-muted">{flag.env}</p>
            {flag.note ? (
              <p className="mt-2 font-sans text-[11px] leading-snug text-gray-mid">{flag.note}</p>
            ) : null}
          </li>
        ))}
      </ul>

      <dl className="grid gap-3 font-sans text-xs text-gray-mid sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <dt className="uppercase tracking-nav text-gray-muted">Commission hold</dt>
          <dd className="text-black">{getCommissionHoldDays()} days</dd>
        </div>
        <div>
          <dt className="uppercase tracking-nav text-gray-muted">Dormancy</dt>
          <dd className="text-black">{getPartnerDormancyDays()} days without activity</dd>
        </div>
        <div>
          <dt className="uppercase tracking-nav text-gray-muted">Opportunity ownership</dt>
          <dd className="text-black">{getPartnerOpportunityOwnershipDays()} days</dd>
        </div>
        <div>
          <dt className="uppercase tracking-nav text-gray-muted">Minimum payout</dt>
          <dd className="text-black">{formatCurrency(getPartnerMinPayoutCents())}</dd>
        </div>
      </dl>
    </section>
  );
}
