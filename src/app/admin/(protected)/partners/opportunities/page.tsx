import Link from "next/link";
import { updateOpportunityAction } from "@/app/actions/partner-admin-actions";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminMetricGrid } from "@/components/admin/AdminMetricGrid";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PartnerAccessDenied } from "@/components/admin/partners/PartnerAccessDenied";
import { PartnerActionForm } from "@/components/admin/partners/PartnerActionForm";
import {
  StatusPill,
  centsToInput,
  compactInputClass,
  shortId,
} from "@/components/admin/partners/partner-admin-ui";
import { formatCurrency, formatDate } from "@/lib/admin/admin-format";
import { ROUTES } from "@/lib/constants";
import { getPartnerAdminAccess } from "@/lib/partner/partner-admin-auth";
import {
  OPPORTUNITY_STATUSES,
  listAdminOpportunities,
  loadOrNull,
  type AdminOpportunity,
} from "@/lib/partner/partner-admin-repository";
import { findOpportunityDuplicates } from "@/lib/partner/partner-portal-repository";
import {
  isPartnerCampaignCommissionsEnabled,
  getPartnerOpportunityOwnershipDays,
} from "@/lib/partner/partner-config";
import { canManageCampaigns, canManageFinance } from "@/lib/partner/partner-roles";

type PageProps = { searchParams: Promise<{ status?: string }> };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
        {label}
      </span>
      {children}
    </label>
  );
}

function MoneyField({
  name,
  label,
  cents,
  disabled,
}: {
  name: string;
  label: string;
  cents: number | null;
  disabled?: boolean;
}) {
  return (
    <Field label={label}>
      <input
        name={name}
        inputMode="decimal"
        defaultValue={centsToInput(cents)}
        placeholder="0.00"
        disabled={disabled}
        className={`${compactInputClass} w-full`}
      />
    </Field>
  );
}

type DuplicateInfo = { id: string; partnerName: string; status: string; createdAt: string };

async function loadDuplicateInfo(
  opportunity: AdminOpportunity,
  byId: Map<string, AdminOpportunity>
): Promise<DuplicateInfo[]> {
  const matches = await loadOrNull("opportunity duplicates", () =>
    findOpportunityDuplicates({
      companyName: opportunity.companyName,
      contactEmail: opportunity.contactEmail,
      excludeOpportunityId: opportunity.id,
    })
  );
  return (matches ?? []).map((match) => ({
    id: match.id,
    partnerName: byId.get(match.id)?.partnerName ?? "Another partner",
    status: match.status,
    createdAt: match.createdAt,
  }));
}

function OpportunityCard({
  opportunity,
  duplicates,
  mayEditCommission,
}: {
  opportunity: AdminOpportunity;
  duplicates: DuplicateInfo[];
  mayEditCommission: boolean;
}) {
  const inReview = opportunity.status === "duplicate_review";

  return (
    <article className="space-y-4 border border-black/10 p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-serif text-xl text-black">
            {opportunity.companyName}
            {opportunity.propertyName ? ` — ${opportunity.propertyName}` : ""}
          </p>
          <p className="font-sans text-xs text-gray-mid">
            {opportunity.contactName} · {opportunity.contactEmail} · registered by{" "}
            {opportunity.partnerName}
          </p>
        </div>
        <div className="text-right">
          <StatusPill
            label={opportunity.status}
            tone={
              inReview
                ? "warn"
                : opportunity.status === "closed_lost"
                  ? "bad"
                  : opportunity.status === "commission_settled" || opportunity.status === "completed"
                    ? "good"
                    : "info"
            }
          />
          <p className="mt-1 font-mono text-[10px] text-gray-muted">
            {shortId(opportunity.id)} · {formatDate(opportunity.createdAt)}
          </p>
          <p className="font-sans text-[10px] text-gray-muted">
            Ownership until {formatDate(opportunity.ownershipExpiresAt)}
          </p>
        </div>
      </header>

      {opportunity.needs || opportunity.budgetRange ? (
        <p className="font-sans text-xs leading-relaxed text-gray-mid">
          {opportunity.budgetRange ? `Budget: ${opportunity.budgetRange}. ` : ""}
          {opportunity.needs ?? ""}
        </p>
      ) : null}

      {inReview || opportunity.duplicateOfId || duplicates.length > 0 ? (
        <div className="space-y-2 border border-amber-600/40 bg-amber-50 p-3 font-sans text-xs text-amber-900">
          <p className="font-medium uppercase tracking-nav">Duplicate review</p>
          {duplicates.length > 0 ? (
            <ul className="list-disc space-y-0.5 pl-4">
              {duplicates.map((duplicate) => (
                <li key={duplicate.id}>
                  Earlier registration {shortId(duplicate.id)} by {duplicate.partnerName} (
                  {duplicate.status.replace(/_/g, " ")}, {formatDate(duplicate.createdAt)}) still
                  holds ownership.
                </li>
              ))}
            </ul>
          ) : (
            <p>No other active registration matches now.</p>
          )}
          {opportunity.duplicateOfId ? (
            <p>Flagged as a duplicate of {shortId(opportunity.duplicateOfId)}.</p>
          ) : null}
        </div>
      ) : null}

      <p className="font-sans text-xs text-gray-mid">
        Staff handoff: Ivara owns qualification, proposal, creator confirmation, and delivery.
        Commercial terms:{" "}
        {opportunity.agencyFeeCents == null && opportunity.partnerCommissionCents == null
          ? "unset. Do not invent a rate."
          : "recorded by staff from the approved arrangement."}{" "}
        Creator payables stay separate from partner commission.
      </p>

      <PartnerActionForm
        action={updateOpportunityAction}
        fields={{ opportunityId: opportunity.id }}
        submitLabel="Save"
        className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Field label="Pipeline status">
          <select
            name="status"
            defaultValue={opportunity.status}
            className={`${compactInputClass} w-full`}
          >
            {OPPORTUNITY_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </Field>
        <MoneyField name="agencyFee" label="Agency fee" cents={opportunity.agencyFeeCents} />
        <MoneyField name="creatorFees" label="Creator fees" cents={opportunity.creatorFeesCents} />
        <MoneyField
          name="productionCosts"
          label="Production costs"
          cents={opportunity.productionCostsCents}
        />
        <MoneyField name="adSpend" label="Ad spend" cents={opportunity.adSpendCents} />
        <MoneyField name="passThrough" label="Pass-through" cents={opportunity.passThroughCents} />
        {mayEditCommission ? (
          <MoneyField
            name="partnerCommission"
            label="Partner commission"
            cents={opportunity.partnerCommissionCents}
          />
        ) : (
          <Field label="Partner commission">
            <input
              disabled
              value={centsToInput(opportunity.partnerCommissionCents) || "—"}
              readOnly
              className={`${compactInputClass} w-full`}
              title="Editable by finance when campaign commissions are enabled"
            />
          </Field>
        )}
        <Field label="Duplicate decision">
          <select name="duplicateResolution" defaultValue="keep" className={`${compactInputClass} w-full`}>
            <option value="keep">No change</option>
            <option value="not_duplicate">Not a duplicate</option>
            <option value="confirm_duplicate">Confirm duplicate (close)</option>
          </select>
        </Field>
        <div className="sm:col-span-2 xl:col-span-4">
          <Field label="Staff notes">
            <input
              name="staffNotes"
              defaultValue={opportunity.staffNotes ?? ""}
              maxLength={3000}
              className={`${compactInputClass} w-full`}
            />
          </Field>
        </div>
      </PartnerActionForm>
    </article>
  );
}

export default async function AdminPartnerOpportunitiesPage({ searchParams }: PageProps) {
  const { roles } = await getPartnerAdminAccess();
  if (!canManageCampaigns(roles)) {
    return <PartnerAccessDenied area="Campaign opportunities" need="campaigns" />;
  }

  const params = await searchParams;
  const status = OPPORTUNITY_STATUSES.find((value) => value === params.status);
  const loaded = await loadOrNull("opportunities", () => listAdminOpportunities({ status }));
  const opportunities = loaded ?? [];
  const byId = new Map(opportunities.map((opportunity) => [opportunity.id, opportunity]));

  // Only compute live duplicate matches for rows that need a decision (keeps the page fast).
  const duplicateEntries = await Promise.all(
    opportunities.map(
      async (opportunity) =>
        [
          opportunity.id,
          opportunity.status === "duplicate_review" || opportunity.duplicateOfId
            ? await loadDuplicateInfo(opportunity, byId)
            : [],
        ] as const
    )
  );
  const duplicatesById = new Map(duplicateEntries);

  const mayEditCommission = canManageFinance(roles) && isPartnerCampaignCommissionsEnabled();
  const reviewCount = opportunities.filter((row) => row.status === "duplicate_review").length;
  const agencyFees = opportunities.reduce((sum, row) => sum + (row.agencyFeeCents ?? 0), 0);

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Partner Platform"
        title="Campaign Opportunities"
        description={`Hospitality and creator campaign pipeline. Ivara controls proposals, contracts, and fulfillment; partners originate opportunities. Registrations hold ownership for ${getPartnerOpportunityOwnershipDays()} days.`}
      />

      <AdminMetricGrid
        metrics={[
          { label: "Opportunities Shown", value: String(opportunities.length) },
          {
            label: "Duplicate Review",
            value: String(reviewCount),
            detail: "Need an ownership decision",
          },
          {
            label: "Agency Fees Recorded",
            value: formatCurrency(agencyFees),
            detail: "Across opportunities shown",
          },
        ]}
      />

      <nav className="flex flex-wrap gap-3 font-sans text-xs uppercase tracking-nav" aria-label="Filter opportunities">
        <Link
          href={ROUTES.adminPartnersOpportunities}
          className={status ? "text-gray-mid hover:text-black" : "text-black underline"}
        >
          All
        </Link>
        {OPPORTUNITY_STATUSES.map((value) => (
          <Link
            key={value}
            href={`${ROUTES.adminPartnersOpportunities}?status=${value}`}
            className={status === value ? "text-black underline" : "text-gray-mid hover:text-black"}
          >
            {value.replace(/_/g, " ")}
          </Link>
        ))}
      </nav>

      {loaded === null ? (
        <p className="border border-red-700/30 bg-red-50 px-3 py-2 font-sans text-xs text-red-800">
          Could not load opportunities. Check that the partner platform migration has been applied.
        </p>
      ) : opportunities.length === 0 ? (
        <AdminEmptyState
          title="No opportunities"
          description="Partner-registered hospitality opportunities will appear here."
        />
      ) : (
        <div className="space-y-4">
          {opportunities.map((opportunity) => (
            <OpportunityCard
              key={opportunity.id}
              opportunity={opportunity}
              duplicates={duplicatesById.get(opportunity.id) ?? []}
              mayEditCommission={mayEditCommission}
            />
          ))}
        </div>
      )}
    </div>
  );
}
