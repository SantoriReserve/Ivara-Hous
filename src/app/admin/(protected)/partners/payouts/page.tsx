import {
  cancelDraftPayoutBatchAction,
  createDraftPayoutBatchAction,
  restoreFailedPayoutsAction,
  runTestMoneyPayoutPreviewAction,
  sendPayoutBatchAction,
} from "@/app/actions/partner-admin-actions";
import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminMetricGrid } from "@/components/admin/AdminMetricGrid";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PartnerAccessDenied } from "@/components/admin/partners/PartnerAccessDenied";
import { PartnerActionForm } from "@/components/admin/partners/PartnerActionForm";
import { StatusPill, shortId } from "@/components/admin/partners/partner-admin-ui";
import { formatCurrency, formatDateTime } from "@/lib/admin/admin-format";
import { getPartnerAdminAccess } from "@/lib/partner/partner-admin-auth";
import {
  getPayableSummary,
  listPayoutBatches,
  loadOrNull,
  type AdminPayoutBatch,
  type PayableSummaryRow,
} from "@/lib/partner/partner-admin-repository";
import { getPartnerPayoutStatusLabel } from "@/lib/partner/partner-config";
import { canManageFinance } from "@/lib/partner/partner-roles";
import { getPayoutAdapter } from "@/lib/partner/payout-adapter";
import { getPartnerProviderAcceptance } from "@/lib/partner/partner-provider-acceptance";
import {
  isTestMoneyPreviewEnabled,
  listInitiatedPayoutItems,
} from "@/lib/partner/payout-simulation";

export default async function AdminPartnerPayoutsPage() {
  const { roles } = await getPartnerAdminAccess();
  if (!canManageFinance(roles)) {
    return <PartnerAccessDenied area="Payouts" need="finance" />;
  }

  const adapter = getPayoutAdapter();
  const payoutsDisabled = adapter.id === "disabled";

  const [batchesResult, payable, initiated] = await Promise.all([
    loadOrNull("payout batches", () => listPayoutBatches()),
    loadOrNull("payable summary", getPayableSummary),
    loadOrNull("unreconciled payouts", listInitiatedPayoutItems),
  ]);
  const batches = batchesResult ?? [];

  const draftable = payable?.rows.filter(
    (row) => row.payoutEligible && row.payoutVerificationStatus === "verified" && row.meetsMinimum
  );

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Partner Platform"
        title="Payouts"
        description="Draft payout batches from payable commissions. Drafts never contact a provider and never change commission status."
      />

      <div
        role="status"
        className={`border px-5 py-4 font-sans text-sm leading-relaxed ${
          payoutsDisabled
            ? "border-amber-600/40 bg-amber-50 text-amber-900"
            : "border-emerald-700/40 bg-emerald-50 text-emerald-900"
        }`}
      >
        <p className="font-medium uppercase tracking-nav text-xs">
          {payoutsDisabled ? "Live payouts disabled" : `Payout adapter: ${adapter.id}`}
        </p>
        <p className="mt-1">{getPartnerPayoutStatusLabel()}</p>
        <p className="mt-1 text-xs">{getPartnerProviderAcceptance().payoutsReason}</p>
        <p className="mt-1 text-xs">{getPartnerProviderAcceptance().customerPaymentsReason}</p>
        {payoutsDisabled ? (
          <p className="mt-1 text-xs">
            Sending a batch is refused while payouts are disabled. You can still prepare drafts to
            review amounts.
          </p>
        ) : null}
      </div>

      <AdminMetricGrid
        metrics={[
          {
            label: "Payout Provider",
            value: adapter.id,
            detail: adapter.capabilities.movesRealMoney ? "Moves real money" : "No real money movement",
          },
          {
            label: "Payable Partners",
            value: String(payable?.rows.length ?? "—"),
            detail: `${draftable?.length ?? 0} ready for a draft`,
          },
          {
            label: "Payable Total",
            value: formatCurrency(
              (payable?.rows ?? []).reduce((sum, row) => sum + row.totalCents, 0)
            ),
            detail: payable
              ? `Minimum per partner ${formatCurrency(payable.minPayoutCents)}`
              : undefined,
          },
        ]}
      />

      {isTestMoneyPreviewEnabled() ? (
        <section className="space-y-3 border border-black p-6" aria-labelledby="test-money">
          <h3 id="test-money" className="font-serif text-2xl text-black">
            Test-money preview
          </h3>
          <p className="max-w-3xl font-sans text-xs leading-relaxed text-gray-mid">
            These actions use isolated test accounts only. They label every amount as test money and
            never contact a bank. Run the failure first, then complete the recovered payout.
          </p>
          <div className="flex flex-wrap gap-3">
            <PartnerActionForm
              action={runTestMoneyPayoutPreviewAction}
              fields={{ phase: "fail" }}
              submitLabel="Simulate failed test payout"
              confirmMessage="Simulate a failed test payout? No real money will move."
            />
            <PartnerActionForm
              action={runTestMoneyPayoutPreviewAction}
              fields={{ phase: "complete" }}
              submitLabel="Complete recovered test payout"
              confirmMessage="Confirm the labeled test payout simulation? No real money will move."
            />
            <PartnerActionForm
              action={restoreFailedPayoutsAction}
              submitLabel="Restore failed payouts to payable"
              variant="secondary"
            />
          </div>
        </section>
      ) : null}

      <section className="space-y-3 border border-black/10 p-6" aria-labelledby="draft-batch">
        <h3 id="draft-batch" className="font-serif text-2xl text-black">
          Create draft batch
        </h3>
        <p className="max-w-3xl font-sans text-xs leading-relaxed text-gray-mid">
          Includes payable commissions for verified, payout-eligible, unrestricted partners at or
          above the minimum. Commissions already in an open batch are excluded.
          {payable && payable.skippedLocked > 0
            ? ` ${payable.skippedLocked} allocation(s) are already in open batches.`
            : ""}
        </p>
        <PartnerActionForm
          action={createDraftPayoutBatchAction}
          submitLabel="Create draft batch"
          confirmMessage="Create a draft payout batch? No money will be sent."
        />
      </section>

      <section className="space-y-3" aria-labelledby="payable-partners">
        <h3 id="payable-partners" className="font-serif text-2xl text-black">
          Payable by partner
        </h3>
        <AdminDataTable<PayableSummaryRow>
          rows={payable?.rows ?? []}
          emptyMessage="No payable commissions right now."
          columns={[
            { key: "partner", header: "Partner", render: (row) => row.partnerName },
            {
              key: "amount",
              header: "Payable",
              render: (row) => formatCurrency(row.totalCents, row.currency),
            },
            { key: "count", header: "Allocations", render: (row) => String(row.allocationCount) },
            {
              key: "verification",
              header: "Verification",
              render: (row) => (
                <StatusPill
                  label={row.payoutVerificationStatus}
                  tone={row.payoutVerificationStatus === "verified" ? "good" : "warn"}
                />
              ),
            },
            {
              key: "ready",
              header: "Draft-ready",
              render: (row) =>
                row.payoutEligible && row.payoutVerificationStatus === "verified" && row.meetsMinimum
                  ? "Yes"
                  : !row.meetsMinimum
                    ? "Below minimum"
                    : "Not payout-ready",
            },
          ]}
        />
      </section>

      <section className="space-y-3" aria-labelledby="reconciliation">
        <h3 id="reconciliation" className="font-serif text-2xl text-black">
          Reconciliation
        </h3>
        <p className="font-sans text-xs text-gray-mid">
          Initiated items stay unreconciled until a provider confirms paid or failed. A submitted
          payout is not paid.
        </p>
        {(initiated ?? []).length === 0 ? (
          <p className="font-sans text-sm text-gray-mid">No initiated payouts are waiting for confirmation.</p>
        ) : (
          <ul className="space-y-2 font-sans text-sm text-black">
            {(initiated ?? []).map((item) => (
              <li key={item.id}>
                {shortId(item.id)} · {formatCurrency(item.amountCents)} ·{" "}
                {item.providerRef ?? "no provider reference"}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="batches">
        <h3 id="batches" className="font-serif text-2xl text-black">
          Batches
        </h3>
        <AdminDataTable<AdminPayoutBatch>
          rows={batches}
          emptyMessage="No payout batches yet."
          columns={[
            {
              key: "id",
              header: "Batch",
              render: (row) => <span className="font-mono text-xs">{shortId(row.id)}</span>,
            },
            {
              key: "status",
              header: "Status",
              render: (row) => (
                <StatusPill
                  label={row.status}
                  tone={row.status === "paid" ? "good" : row.status === "failed" ? "bad" : "neutral"}
                />
              ),
            },
            { key: "provider", header: "Provider", render: (row) => row.provider },
            { key: "items", header: "Partners", render: (row) => String(row.itemCount) },
            {
              key: "total",
              header: "Total",
              render: (row) => formatCurrency(row.totalCents, row.currency),
            },
            { key: "created", header: "Created", render: (row) => formatDateTime(row.createdAt) },
            {
              key: "actions",
              header: "Actions",
              render: (row) =>
                row.status === "draft" ? (
                  <div className="space-y-2">
                    <PartnerActionForm
                      action={sendPayoutBatchAction}
                      fields={{ batchId: row.id }}
                      submitLabel={payoutsDisabled ? "Send (disabled)" : "Send"}
                      variant="secondary"
                      confirmMessage="Attempt to send this payout batch?"
                    />
                    <PartnerActionForm
                      action={cancelDraftPayoutBatchAction}
                      fields={{ batchId: row.id }}
                      submitLabel="Cancel draft"
                      variant="danger"
                      confirmMessage="Cancel this draft batch?"
                    />
                  </div>
                ) : (
                  (row.failureReason ?? "—")
                ),
            },
          ]}
        />
      </section>
    </div>
  );
}
