import Link from "next/link";
import {
  approveCommissionAction,
  approveEligibleCommissionsAction,
  holdCommissionAction,
  releaseCommissionAction,
} from "@/app/actions/partner-admin-actions";
import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminMetricGrid } from "@/components/admin/AdminMetricGrid";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PartnerAccessDenied } from "@/components/admin/partners/PartnerAccessDenied";
import { PartnerActionForm } from "@/components/admin/partners/PartnerActionForm";
import {
  StatusPill,
  compactInputClass,
  shortId,
  toneForCommissionStatus,
} from "@/components/admin/partners/partner-admin-ui";
import { formatCurrency, formatDate } from "@/lib/admin/admin-format";
import { ROUTES } from "@/lib/constants";
import { getCommissionHoldDays } from "@/lib/partner/commission-service";
import { getPartnerAdminAccess } from "@/lib/partner/partner-admin-auth";
import {
  getCommissionStatusTotals,
  isCommissionStatus,
  listAdminCommissions,
  loadOrNull,
  type AdminCommissionRow,
} from "@/lib/partner/partner-admin-repository";
import { canManageFinance } from "@/lib/partner/partner-roles";
import type { CommissionStatus } from "@/lib/partner/partner-types";

type PageProps = { searchParams: Promise<{ status?: string; partner?: string }> };

const STATUS_FILTERS: CommissionStatus[] = [
  "pending",
  "approved",
  "payable",
  "payout_initiated",
  "paid",
  "held",
  "disputed",
  "reversed",
];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function RowActions({ row }: { row: AdminCommissionRow }) {
  const fields = { allocationId: row.id };
  const canApprove = row.status === "pending" || row.status === "held";
  const canHold = row.status === "pending" || row.status === "approved" || row.status === "payable";
  const canRelease = row.status === "held" || row.status === "disputed";

  if (!canApprove && !canHold && !canRelease) {
    return <span className="text-xs text-gray-muted">No manual actions</span>;
  }

  return (
    <div className="space-y-2">
      {canApprove ? (
        <PartnerActionForm
          action={approveCommissionAction}
          fields={fields}
          submitLabel="Approve"
          confirmMessage="Approve this commission now, ahead of the normal hold window?"
        />
      ) : null}
      {canHold ? (
        <PartnerActionForm
          action={holdCommissionAction}
          fields={fields}
          submitLabel="Hold"
          variant="secondary"
          className="flex flex-wrap items-center gap-1.5"
        >
          <input
            name="reason"
            required
            maxLength={500}
            placeholder="Reason"
            className={`${compactInputClass} w-36`}
            aria-label="Hold reason"
          />
        </PartnerActionForm>
      ) : null}
      {canRelease ? (
        <PartnerActionForm
          action={releaseCommissionAction}
          fields={fields}
          submitLabel="Release hold"
          variant="secondary"
        />
      ) : null}
    </div>
  );
}

export default async function AdminPartnerCommissionsPage({ searchParams }: PageProps) {
  const { roles } = await getPartnerAdminAccess();
  if (!canManageFinance(roles)) {
    return <PartnerAccessDenied area="Commissions" need="finance" />;
  }

  const params = await searchParams;
  const status = isCommissionStatus(params.status) ? params.status : undefined;
  const partnerId = params.partner && UUID_PATTERN.test(params.partner) ? params.partner : undefined;

  const [rowsResult, totals] = await Promise.all([
    loadOrNull("commission list", () => listAdminCommissions({ status, partnerId })),
    loadOrNull("commission totals", getCommissionStatusTotals),
  ]);
  const rows = rowsResult ?? [];
  const holdDays = getCommissionHoldDays();

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Partner Platform"
        title="Commissions"
        description={`Allocations accrue as pending and become eligible for approval after a ${holdDays}-day refund window on completed purchases. Held and disputed commissions are never auto-approved.`}
      />

      {totals ? (
        <AdminMetricGrid
          metrics={[
            {
              label: "Pending",
              value: formatCurrency(totals.pending.cents),
              detail: `${totals.pending.count} allocation(s)`,
            },
            {
              label: "Approved / Payable",
              value: formatCurrency(totals.approved.cents + totals.payable.cents),
              detail: `${totals.approved.count + totals.payable.count} allocation(s)`,
            },
            {
              label: "Paid",
              value: formatCurrency(totals.paid.cents + totals.payout_initiated.cents),
              detail: `${totals.paid.count + totals.payout_initiated.count} allocation(s)`,
            },
            {
              label: "Held / Disputed",
              value: formatCurrency(totals.held.cents + totals.disputed.cents),
              detail: `${totals.held.count + totals.disputed.count} allocation(s)`,
            },
            {
              label: "Reversed",
              value: String(totals.reversed.count),
              detail: "Fully reversed by refunds",
            },
          ]}
        />
      ) : null}

      <section className="space-y-3 border border-black/10 p-6" aria-labelledby="approve-job">
        <h3 id="approve-job" className="font-serif text-2xl text-black">
          Approve eligible commissions
        </h3>
        <p className="max-w-3xl font-sans text-xs leading-relaxed text-gray-mid">
          Runs the same job as the scheduled cron: moves pending commissions past the {holdDays}-day
          window to approved when the purchase is completed and the partner is not restricted or
          closed. Safe to run repeatedly.
        </p>
        <PartnerActionForm
          action={approveEligibleCommissionsAction}
          submitLabel="Run approval now"
          confirmMessage="Approve all pending commissions that are past the hold window?"
        />
      </section>

      <nav className="flex flex-wrap gap-3 font-sans text-xs uppercase tracking-nav" aria-label="Filter commissions">
        <Link
          href={ROUTES.adminPartnersCommissions}
          className={status ? "text-gray-mid hover:text-black" : "text-black underline"}
        >
          All
        </Link>
        {STATUS_FILTERS.map((value) => (
          <Link
            key={value}
            href={`${ROUTES.adminPartnersCommissions}?status=${value}`}
            className={status === value ? "text-black underline" : "text-gray-mid hover:text-black"}
          >
            {value.replace(/_/g, " ")}
          </Link>
        ))}
      </nav>

      {rowsResult === null ? (
        <p className="border border-red-700/30 bg-red-50 px-3 py-2 font-sans text-xs text-red-800">
          Could not load commissions. Check that the partner platform migration has been applied.
        </p>
      ) : null}

      <AdminDataTable<AdminCommissionRow>
        rows={rows}
        emptyMessage="No commission allocations match this filter."
        columns={[
          {
            key: "partner",
            header: "Partner",
            render: (row) => (
              <div>
                <p>{row.partnerName}</p>
                <p className="text-[11px] text-gray-muted">
                  {row.partnerAccountStatus ?? "—"} · {row.role.replace(/_/g, " ")}
                </p>
              </div>
            ),
          },
          {
            key: "purchase",
            header: "Purchase",
            render: (row) => (
              <div className="text-xs">
                <p>{row.productSlug ?? "—"}</p>
                <p className="text-gray-mid">{row.customerLabel ?? "—"}</p>
                <p className="font-mono text-[10px] text-gray-muted">
                  {shortId(row.purchaseId)} · {row.purchaseStatus ?? "unknown"}
                </p>
              </div>
            ),
          },
          {
            key: "amount",
            header: "Amount",
            render: (row) => (
              <div className="text-xs">
                <p className="text-sm">{formatCurrency(row.amountCents, row.currency)}</p>
                {row.originalAmountCents !== row.amountCents ? (
                  <p className="text-gray-mid">
                    of {formatCurrency(row.originalAmountCents, row.currency)} (partly reversed)
                  </p>
                ) : null}
                <p className="text-gray-muted">
                  {(row.bps / 100).toFixed(2)}% of {formatCurrency(row.baseAmountCents, row.currency)}
                </p>
              </div>
            ),
          },
          {
            key: "status",
            header: "Status",
            render: (row) => (
              <div className="space-y-1">
                <StatusPill label={row.status} tone={toneForCommissionStatus(row.status)} />
                {row.holdReason ? (
                  <p className="max-w-[14rem] text-[11px] text-amber-800">{row.holdReason}</p>
                ) : null}
              </div>
            ),
          },
          {
            key: "dates",
            header: "Dates",
            render: (row) => (
              <div className="text-xs">
                <p>Created {formatDate(row.createdAt)}</p>
                <p className="text-gray-mid">Approved {formatDate(row.approvedAt)}</p>
              </div>
            ),
          },
          { key: "actions", header: "Actions", render: (row) => <RowActions row={row} /> },
        ]}
      />
    </div>
  );
}
