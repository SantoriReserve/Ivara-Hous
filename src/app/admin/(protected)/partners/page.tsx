import Link from "next/link";
import { updatePartnerStatusAction } from "@/app/actions/partner-admin-actions";
import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminMetricGrid } from "@/components/admin/AdminMetricGrid";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PartnerAccessDenied } from "@/components/admin/partners/PartnerAccessDenied";
import { PartnerActionForm } from "@/components/admin/partners/PartnerActionForm";
import { PartnerFeatureFlags } from "@/components/admin/partners/PartnerFeatureFlags";
import {
  StatusPill,
  compactInputClass,
  filterInputClass,
  toneForPartnerStatus,
} from "@/components/admin/partners/partner-admin-ui";
import { formatCurrency, formatDate, formatPercent } from "@/lib/admin/admin-format";
import { parseIncludeTestData } from "@/lib/admin/admin-test-data";
import { ROUTES } from "@/lib/constants";
import { getPartnerAdminAccess } from "@/lib/partner/partner-admin-auth";
import { listPartnerResources } from "@/lib/partner/partner-portal-repository";
import {
  getPartnerActivitySummaries,
  getPartnerFounderMetrics,
  getPartnerStatusCounts,
  countOpenExceptions,
  loadOrNull,
  type PartnerActivitySummary,
  type PartnerFounderMetrics,
} from "@/lib/partner/partner-admin-repository";
import { listPartnersForAdmin } from "@/lib/partner/partner-repository";
import { canManageFinance, canManagePartners } from "@/lib/partner/partner-roles";
import type { PartnerAccountStatus, PartnerRecord } from "@/lib/partner/partner-types";

const PAGE_SIZE = 50;
const STATUS_OPTIONS: PartnerAccountStatus[] = [
  "registered",
  "onboarding",
  "qualified",
  "payout_ready",
  "dormant",
  "restricted",
  "closed",
];

type PageProps = {
  searchParams: Promise<{
    q?: string;
    status?: string;
    sales?: string;
    page?: string;
    includeTestData?: string;
  }>;
};

function pageHref(params: Record<string, string | undefined>, page: number): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  if (page > 1) query.set("page", String(page));
  const qs = query.toString();
  return qs ? `${ROUTES.adminPartners}?${qs}` : ROUTES.adminPartners;
}

function FounderMetrics({ metrics }: { metrics: PartnerFounderMetrics }) {
  const { currency } = metrics;
  return (
    <section className="space-y-4" aria-labelledby="founder-metrics">
      <div>
        <h3 id="founder-metrics" className="font-serif text-2xl text-black">
          Founder metrics
        </h3>
        <p className="mt-1 max-w-3xl font-sans text-xs leading-relaxed text-gray-mid">
          Judged on collected revenue versus commissions owed, not network size. Revenue is
          completed purchases attributed to non-test partners; commissions exclude reversed
          amounts.
        </p>
      </div>
      <AdminMetricGrid
        metrics={[
          {
            label: "Partner-Attributed Revenue",
            value: formatCurrency(metrics.attributedRevenueCents, currency),
            detail: `${metrics.attributedPurchaseCount} purchase(s) · ${formatCurrency(metrics.totalRevenueCents, currency)} total platform revenue`,
          },
          {
            label: "Commissions Owed",
            value: formatCurrency(metrics.commissionsLiveCents, currency),
            detail: `${formatCurrency(metrics.commissionsPendingCents, currency)} pending · ${formatCurrency(metrics.commissionsPayableCents, currency)} payable · ${formatCurrency(metrics.commissionsPaidCents, currency)} paid`,
          },
          {
            label: "Retained After Commissions",
            value: formatCurrency(metrics.retainedAfterCommissionsCents, currency),
            detail: "Attributed revenue minus live commissions",
          },
          {
            label: "Commission Cost",
            value:
              metrics.commissionCostPct === null
                ? "—"
                : formatPercent(metrics.commissionCostPct, 1),
            detail: "Live commissions ÷ attributed revenue",
          },
          {
            label: "Held / Disputed",
            value: formatCurrency(metrics.commissionsHeldCents, currency),
            detail: `${formatCurrency(metrics.commissionsReversedCents, currency)} reversed by refunds`,
          },
          {
            label: "Travel Commission Received",
            value: formatCurrency(metrics.travelReceivedCommissionCents, currency),
            detail: `${metrics.travelIntroCount} introduction(s) · manually reconciled`,
          },
          {
            label: "Campaign Agency Fees",
            value: formatCurrency(metrics.campaignAgencyFeeCents, currency),
            detail: `${formatCurrency(metrics.campaignPartnerCommissionCents, currency)} partner commission on paid campaigns`,
          },
        ]}
      />
    </section>
  );
}

function PartnerControls({
  partner,
  canFinance,
}: {
  partner: PartnerRecord;
  canFinance: boolean;
}) {
  const restricted = partner.accountStatus === "restricted" || partner.accountStatus === "closed";
  const canReinstate = restricted || partner.accountStatus === "dormant";

  return (
    <PartnerActionForm
      action={updatePartnerStatusAction}
      fields={{ partnerId: partner.id }}
      submitLabel="Apply"
      variant="secondary"
      className="flex flex-wrap items-center gap-1.5"
    >
      <select name="intent" required defaultValue="" className={compactInputClass} aria-label="Partner action">
        <option value="" disabled>
          Action…
        </option>
        {canReinstate ? <option value="reinstate">Reinstate</option> : null}
        {!restricted ? <option value="restrict">Restrict (reason)</option> : null}
        {partner.accountStatus !== "closed" ? <option value="close">Close</option> : null}
        {partner.salesEligible ? (
          <option value="sales_eligible_off">Sales eligibility off</option>
        ) : (
          <option value="sales_eligible_on">Sales eligibility on</option>
        )}
        {canFinance ? (
          partner.payoutEligible ? (
            <option value="payout_eligible_off">Payout eligibility off</option>
          ) : (
            <option value="payout_eligible_on">Payout eligibility on</option>
          )
        ) : null}
      </select>
      <input
        name="reason"
        maxLength={500}
        placeholder="Reason (required to restrict)"
        className={`${compactInputClass} w-44`}
        aria-label="Reason"
      />
    </PartnerActionForm>
  );
}

export default async function AdminPartnersPage({ searchParams }: PageProps) {
  const { roles } = await getPartnerAdminAccess();
  const mayManage = canManagePartners(roles);
  const mayFinance = canManageFinance(roles);
  if (!mayManage && !mayFinance) {
    return <PartnerAccessDenied area="Partners" need="partners" />;
  }

  const params = await searchParams;
  const includeTestData = parseIncludeTestData(params.includeTestData);
  const search = params.q?.trim().slice(0, 80) || undefined;
  const status = STATUS_OPTIONS.find((option) => option === params.status);
  const sales = params.sales === "yes" ? true : params.sales === "no" ? false : undefined;
  const page = Math.max(1, Math.floor(Number(params.page) || 1));

  const [metrics, statusCounts, openExceptions, listResult, resources] = await Promise.all([
    mayFinance
      ? loadOrNull("founder metrics", () => getPartnerFounderMetrics({ includeTestData }))
      : Promise.resolve(null),
    loadOrNull("status counts", getPartnerStatusCounts),
    loadOrNull("open exceptions", countOpenExceptions),
    mayManage
      ? loadOrNull("partner list", () =>
          listPartnersForAdmin({
            search,
            status,
            salesEligible: sales,
            isTestAccount: includeTestData ? undefined : false,
            limit: PAGE_SIZE,
            offset: (page - 1) * PAGE_SIZE,
          })
        )
      : Promise.resolve({ partners: [] as PartnerRecord[], total: 0 }),
    loadOrNull("partner resources", listPartnerResources),
  ]);

  const list = listResult ?? { partners: [] as PartnerRecord[], total: 0 };
  const activity =
    (await loadOrNull("partner activity", () =>
      getPartnerActivitySummaries(list.partners.map((partner) => partner.id))
    )) ?? new Map<string, PartnerActivitySummary>();

  const filterParams = {
    q: search,
    status,
    sales: params.sales === "yes" || params.sales === "no" ? params.sales : undefined,
    includeTestData: includeTestData ? "true" : undefined,
  };
  const totalPages = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
  const currency = metrics?.currency ?? "usd";

  return (
    <div className="space-y-10">
      <AdminPageHeader
        eyebrow="Partner Platform"
        title="Partners"
        description="Private partner program operations: partner status, activity, and the economics behind it. Dormant accounts are hidden unless you filter by Dormant. Live partner charges and payouts stay off until you enable them."
        actions={
          openExceptions ? (
            <Link
              href={ROUTES.adminPartnersExceptions}
              className="border border-black/20 px-3 py-2 font-sans text-xs uppercase tracking-nav text-gray-mid transition-colors hover:border-black hover:text-black"
            >
              {openExceptions} open exception{openExceptions === 1 ? "" : "s"}
            </Link>
          ) : null
        }
      />

      <section className="border border-black/10 bg-white p-6" aria-labelledby="missing-assets">
        <h2 id="missing-assets" className="font-serif text-2xl text-black">
          Missing founder files
        </h2>
        <p className="mt-2 font-sans text-sm text-gray-mid">
          These approved resources have written guidance and no separate uploaded file. Partners can print or download that text. A missing file is not a finished designed asset.
        </p>
        <ul className="mt-4 space-y-2 font-sans text-sm text-black">
          {(resources ?? []).filter((resource) => !resource.assetUrl).length === 0 ? (
            <li>No missing files in the published resource list.</li>
          ) : (
            (resources ?? [])
              .filter((resource) => !resource.assetUrl)
              .map((resource) => <li key={resource.id}>{resource.title}</li>)
          )}
        </ul>
      </section>

      {metrics ? <FounderMetrics metrics={metrics} /> : null}

      {metrics || statusCounts ? (
        <section className="space-y-4" aria-labelledby="activity-summary">
          <h3 id="activity-summary" className="font-serif text-2xl text-black">
            Activity summary
          </h3>
          <AdminMetricGrid
            metrics={[
              {
                label: "Partners With Sales",
                value: String(metrics?.network.partnersWithSales ?? "—"),
                detail: "Have at least one attributed completed purchase",
              },
              {
                label: "Active (30 Days)",
                value: String(metrics?.network.activeLast30Days ?? "—"),
                detail: "Meaningful activity, not logins",
              },
              {
                label: "Sales Eligible",
                value: String(metrics?.network.salesEligible ?? "—"),
              },
              {
                label: "Dormant",
                value: String(statusCounts?.dormant ?? "—"),
                detail: "Commissions are preserved",
              },
              {
                label: "Restricted / Closed",
                value: String(
                  statusCounts ? statusCounts.restricted + statusCounts.closed : "—"
                ),
              },
              {
                label: "Registered Partners",
                value: String(metrics?.network.totalPartners ?? "—"),
                detail: "Context only, not a performance KPI",
              },
            ]}
          />
        </section>
      ) : null}

      <PartnerFeatureFlags />

      {mayManage ? (
        <section className="space-y-4" aria-labelledby="partner-list">
          <h3 id="partner-list" className="font-serif text-2xl text-black">
            All partners
          </h3>

          <form method="get" className="flex flex-wrap items-end gap-3 border border-black/10 p-4">
            <label className="space-y-1">
              <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
                Search
              </span>
              <input
                name="q"
                defaultValue={search ?? ""}
                placeholder="Name, email, or referral code"
                className={`${filterInputClass} w-64`}
              />
            </label>
            <label className="space-y-1">
              <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
                Status
              </span>
              <select name="status" defaultValue={status ?? ""} className={filterInputClass}>
                <option value="">Any</option>
                {STATUS_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
                Sales eligible
              </span>
              <select name="sales" defaultValue={filterParams.sales ?? ""} className={filterInputClass}>
                <option value="">Any</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </label>
            {includeTestData ? <input type="hidden" name="includeTestData" value="true" /> : null}
            <button
              type="submit"
              className="border border-black bg-black px-4 py-2 font-sans text-xs uppercase tracking-nav text-white transition-colors hover:bg-white hover:text-black"
            >
              Filter
            </button>
            <Link
              href={includeTestData ? `${ROUTES.adminPartners}?includeTestData=true` : ROUTES.adminPartners}
              className="px-2 py-2 font-sans text-xs uppercase tracking-nav text-gray-muted hover:text-black"
            >
              Reset
            </Link>
          </form>

          {listResult === null ? (
            <p className="border border-red-700/30 bg-red-50 px-3 py-2 font-sans text-xs text-red-800">
              Could not load partners. Check that the partner platform migration has been applied.
            </p>
          ) : null}

          <p className="font-sans text-xs text-gray-mid">
            {list.total} partner{list.total === 1 ? "" : "s"} · page {page} of {totalPages}
          </p>

          <AdminDataTable<PartnerRecord>
            rows={list.partners}
            emptyMessage="No partners match these filters."
            columns={[
              {
                key: "partner",
                header: "Partner",
                render: (partner) => (
                  <div className="space-y-0.5">
                    <p className="text-black">{partner.fullName || "Unnamed"}</p>
                    <p className="text-xs text-gray-mid">{partner.email}</p>
                    <p className="font-mono text-[10px] text-gray-muted">
                      {partner.referralCode}
                      {partner.isTestAccount ? " · test" : ""}
                    </p>
                  </div>
                ),
              },
              {
                key: "status",
                header: "Status",
                render: (partner) => (
                  <div className="space-y-1">
                    <StatusPill
                      label={partner.accountStatus}
                      tone={toneForPartnerStatus(partner.accountStatus)}
                    />
                    <p className="text-[11px] text-gray-mid">
                      Sales {partner.salesEligible ? "✓" : "—"} · Payout{" "}
                      {partner.payoutEligible ? "✓" : "—"}
                    </p>
                    {partner.restrictedReason ? (
                      <p className="max-w-[14rem] text-[11px] text-red-700">
                        {partner.restrictedReason}
                      </p>
                    ) : null}
                  </div>
                ),
              },
              {
                key: "activity",
                header: "Last Activity",
                render: (partner) => (
                  <div className="text-xs">
                    <p>{formatDate(partner.lastMeaningfulActivityAt)}</p>
                    <p className="text-gray-muted">Joined {formatDate(partner.createdAt)}</p>
                  </div>
                ),
              },
              {
                key: "sales",
                header: "Sales",
                render: (partner) => {
                  const summary = activity.get(partner.id);
                  return summary ? (
                    <div className="text-xs">
                      <p>{summary.salesCount} sale(s)</p>
                      <p className="text-gray-mid">{formatCurrency(summary.revenueCents, currency)}</p>
                    </div>
                  ) : (
                    "—"
                  );
                },
              },
              {
                key: "commissions",
                header: "Commissions",
                render: (partner) => {
                  const summary = activity.get(partner.id);
                  return summary ? (
                    <div className="space-y-0.5 text-xs">
                      <p>Pending {formatCurrency(summary.commissionPendingCents, currency)}</p>
                      <p>Payable {formatCurrency(summary.commissionPayableCents, currency)}</p>
                      <p className="text-gray-mid">
                        Paid {formatCurrency(summary.commissionPaidCents, currency)}
                      </p>
                    </div>
                  ) : (
                    "—"
                  );
                },
              },
              {
                key: "open",
                header: "Open Items",
                render: (partner) => {
                  const summary = activity.get(partner.id);
                  return summary ? (
                    <p className="text-xs text-gray-mid">
                      {summary.openTravelIntros} travel · {summary.openOpportunities} campaign
                    </p>
                  ) : (
                    "—"
                  );
                },
              },
              {
                key: "controls",
                header: "Controls",
                render: (partner) => <PartnerControls partner={partner} canFinance={mayFinance} />,
              },
            ]}
          />

          {totalPages > 1 ? (
            <nav className="flex items-center justify-between font-sans text-xs uppercase tracking-nav" aria-label="Pagination">
              {page > 1 ? (
                <Link href={pageHref(filterParams, page - 1)} className="text-gray-mid hover:text-black">
                  ← Previous
                </Link>
              ) : (
                <span />
              )}
              {page < totalPages ? (
                <Link href={pageHref(filterParams, page + 1)} className="text-gray-mid hover:text-black">
                  Next →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
