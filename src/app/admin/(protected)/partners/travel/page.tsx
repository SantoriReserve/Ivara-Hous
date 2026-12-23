import Link from "next/link";
import { updateTravelIntroAction } from "@/app/actions/partner-admin-actions";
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
  TRAVEL_STATUSES,
  listAdminTravelIntros,
  loadOrNull,
  type AdminTravelIntro,
} from "@/lib/partner/partner-admin-repository";
import { isPartnerTravelCommissionsEnabled } from "@/lib/partner/partner-config";
import { canManageTravelOps } from "@/lib/partner/partner-roles";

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

function TravelCard({ intro }: { intro: AdminTravelIntro }) {
  return (
    <article className="space-y-4 border border-black/10 p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-serif text-xl text-black">{intro.travelerName}</p>
          <p className="font-sans text-xs text-gray-mid">
            {intro.travelerEmail} · introduced by {intro.partnerName}
          </p>
        </div>
        <div className="text-right">
          <StatusPill
            label={intro.status}
            tone={
              intro.status === "commission_received" || intro.status === "travelled"
                ? "good"
                : intro.status === "cancelled"
                  ? "bad"
                  : "info"
            }
          />
          <p className="mt-1 font-mono text-[10px] text-gray-muted">
            {shortId(intro.id)} · {formatDate(intro.createdAt)}
          </p>
        </div>
      </header>

      <dl className="grid gap-3 font-sans text-xs text-gray-mid sm:grid-cols-4">
        <div>
          <dt className="uppercase tracking-nav text-gray-muted">Destination</dt>
          <dd className="text-black">{intro.destination ?? "—"}</dd>
        </div>
        <div>
          <dt className="uppercase tracking-nav text-gray-muted">Dates</dt>
          <dd className="text-black">{intro.travelDates ?? "—"}</dd>
        </div>
        <div>
          <dt className="uppercase tracking-nav text-gray-muted">Party</dt>
          <dd className="text-black">{intro.partySize ?? "—"}</dd>
        </div>
        <div>
          <dt className="uppercase tracking-nav text-gray-muted">Budget</dt>
          <dd className="text-black">{intro.budgetRange ?? "—"}</dd>
        </div>
      </dl>

      <p className="font-sans text-xs text-gray-mid">
        Staff handoff: Ivara contacts the traveler and records booking references. Travel commission
        terms stay unset until staff record a received supplier commission. Partner travel payouts
        stay off.
      </p>

      <PartnerActionForm>
        action={updateTravelIntroAction}
        fields={{ travelId: intro.id }}
        submitLabel="Save"
        className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-5"
      >
        <Field label="Status">
          <select name="status" defaultValue={intro.status} className={`${compactInputClass} w-full`}>
            {TRAVEL_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Booking reference">
          <input
            name="bookingReference"
            defaultValue={intro.bookingReference ?? ""}
            maxLength={120}
            className={`${compactInputClass} w-full`}
          />
        </Field>
        <Field label="Supplier reference">
          <input
            name="supplierReference"
            defaultValue={intro.supplierReference ?? ""}
            maxLength={120}
            className={`${compactInputClass} w-full`}
          />
        </Field>
        <Field label={`Commission received (${intro.currency.toUpperCase()})`}>
          <input
            name="receivedCommission"
            inputMode="decimal"
            defaultValue={centsToInput(intro.receivedCommissionCents)}
            placeholder="0.00"
            className={`${compactInputClass} w-full`}
          />
        </Field>
        <Field label="Staff notes">
          <input
            name="staffNotes"
            defaultValue={intro.staffNotes ?? ""}
            maxLength={3000}
            className={`${compactInputClass} w-full`}
          />
        </Field>
      </PartnerActionForm>
    </article>
  );
}

export default async function AdminPartnerTravelPage({ searchParams }: PageProps) {
  const { roles } = await getPartnerAdminAccess();
  if (!canManageTravelOps(roles)) {
    return <PartnerAccessDenied area="Travel introductions" need="travel" />;
  }

  const params = await searchParams;
  const status = TRAVEL_STATUSES.find((value) => value === params.status);
  const loaded = await loadOrNull("travel introductions", () => listAdminTravelIntros({ status }));
  const intros = loaded ?? [];

  const received = intros.reduce((sum, intro) => sum + (intro.receivedCommissionCents ?? 0), 0);
  const open = intros.filter(
    (intro) => !["closed", "cancelled", "commission_received"].includes(intro.status)
  ).length;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Partner Platform"
        title="Travel Introductions"
        description="Staff workflow for traveler introductions: update status, booking and supplier references, and the commission Ivara actually received."
      />

      <div
        role="status"
        className="border border-amber-600/40 bg-amber-50 px-5 py-4 font-sans text-sm leading-relaxed text-amber-900"
      >
        <p className="text-xs font-medium uppercase tracking-nav">Manual reconciliation</p>
        <p className="mt-1">
          Travel commissions are reconciled by hand against supplier statements. Record only
          commission Ivara has actually received. Partner travel commissions are{" "}
          {isPartnerTravelCommissionsEnabled() ? "enabled" : "switched off"} and nothing here
          creates automatic partner payouts.
        </p>
      </div>

      <AdminMetricGrid
        metrics={[
          { label: "Introductions Shown", value: String(intros.length) },
          { label: "Open", value: String(open) },
          {
            label: "Commission Received",
            value: formatCurrency(received),
            detail: "Across the introductions shown",
          },
        ]}
      />

      <nav className="flex flex-wrap gap-3 font-sans text-xs uppercase tracking-nav" aria-label="Filter travel introductions">
        <Link
          href={ROUTES.adminPartnersTravel}
          className={status ? "text-gray-mid hover:text-black" : "text-black underline"}
        >
          All
        </Link>
        {TRAVEL_STATUSES.map((value) => (
          <Link
            key={value}
            href={`${ROUTES.adminPartnersTravel}?status=${value}`}
            className={status === value ? "text-black underline" : "text-gray-mid hover:text-black"}
          >
            {value.replace(/_/g, " ")}
          </Link>
        ))}
      </nav>

      {loaded === null ? (
        <p className="border border-red-700/30 bg-red-50 px-3 py-2 font-sans text-xs text-red-800">
          Could not load travel introductions. Check that the partner platform migration has been
          applied.
        </p>
      ) : intros.length === 0 ? (
        <AdminEmptyState
          title="No travel introductions"
          description="Introductions submitted through partner travel links will appear here."
        />
      ) : (
        <div className="space-y-4">
          {intros.map((intro) => (
            <TravelCard key={intro.id} intro={intro} />
          ))}
        </div>
      )}
    </div>
  );
}
