import Link from "next/link";
import { resolveExceptionAction } from "@/app/actions/partner-admin-actions";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PartnerAccessDenied } from "@/components/admin/partners/PartnerAccessDenied";
import { PartnerActionForm } from "@/components/admin/partners/PartnerActionForm";
import {
  StatusPill,
  compactInputClass,
  shortId,
  toneForSeverity,
} from "@/components/admin/partners/partner-admin-ui";
import { formatDateTime } from "@/lib/admin/admin-format";
import { ROUTES } from "@/lib/constants";
import { getPartnerAdminAccess } from "@/lib/partner/partner-admin-auth";
import {
  isFinanceException,
  listAdminExceptions,
  loadOrNull,
  type AdminException,
} from "@/lib/partner/partner-admin-repository";
import { canManageFinance, canManagePartners } from "@/lib/partner/partner-roles";

type PageProps = { searchParams: Promise<{ status?: string }> };

const FILTERS = [
  { value: "active", label: "Open & in review" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed" },
  { value: "all", label: "All" },
] as const;

export default async function AdminPartnerExceptionsPage({ searchParams }: PageProps) {
  const { roles } = await getPartnerAdminAccess();
  const mayManage = canManagePartners(roles);
  const mayFinance = canManageFinance(roles);
  if (!mayManage && !mayFinance) {
    return <PartnerAccessDenied area="Exceptions" need="exceptions" />;
  }

  const params = await searchParams;
  const filter = FILTERS.find((value) => value.value === params.status)?.value ?? "active";
  const loaded = await loadOrNull("exceptions", () =>
    listAdminExceptions({ status: filter === "all" ? undefined : filter })
  );
  const exceptions = loaded ?? [];

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Partner Platform"
        title="Exceptions"
        description="Items the system could not settle on its own: clawbacks after payout, card disputes on commissioned purchases, and other flags. Money-related exceptions need finance or founder access to resolve."
      />

      <nav className="flex flex-wrap gap-3 font-sans text-xs uppercase tracking-nav" aria-label="Filter exceptions">
        {FILTERS.map((option) => (
          <Link
            key={option.value}
            href={`${ROUTES.adminPartnersExceptions}?status=${option.value}`}
            className={filter === option.value ? "text-black underline" : "text-gray-mid hover:text-black"}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      {loaded === null ? (
        <p className="border border-red-700/30 bg-red-50 px-3 py-2 font-sans text-xs text-red-800">
          Could not load exceptions. Check that the partner platform migration has been applied.
        </p>
      ) : exceptions.length === 0 ? (
        <AdminEmptyState title="Queue is clear" description="No exceptions match this filter." />
      ) : (
        <ul className="space-y-4">
          {exceptions.map((exception: AdminException) => {
            const financial = isFinanceException(exception.kind);
            const mayResolve = financial ? mayFinance : mayManage;
            const active = exception.status === "open" || exception.status === "in_review";

            return (
              <li key={exception.id} className="space-y-3 border border-black/10 p-5">
                <header className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-serif text-xl text-black">{exception.title}</p>
                    <p className="font-sans text-xs text-gray-mid">
                      {exception.kind.replace(/_/g, " ")}
                      {exception.partnerName ? ` · ${exception.partnerName}` : ""}
                      {exception.relatedEntityType
                        ? ` · ${exception.relatedEntityType.replace(/_/g, " ")}${
                            exception.relatedEntityId
                              ? ` ${exception.relatedEntityId.slice(0, 12)}`
                              : ""
                          }`
                        : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    <StatusPill label={exception.severity} tone={toneForSeverity(exception.severity)} />
                    <StatusPill
                      label={exception.status}
                      tone={active ? "warn" : exception.status === "resolved" ? "good" : "neutral"}
                    />
                  </div>
                </header>

                {exception.detail ? (
                  <p className="font-sans text-sm leading-relaxed text-gray-mid">{exception.detail}</p>
                ) : null}
                <p className="font-mono text-[10px] text-gray-muted">
                  {shortId(exception.id)} · opened {formatDateTime(exception.createdAt)}
                  {!active ? ` · closed ${formatDateTime(exception.updatedAt)}` : ""}
                </p>

                {exception.resolutionNotes ? (
                  <p className="border-l-2 border-black/20 pl-3 font-sans text-xs text-gray-mid">
                    {exception.resolutionNotes}
                  </p>
                ) : null}

                {active ? (
                  mayResolve ? (
                    <PartnerActionForm
                      action={resolveExceptionAction}
                      fields={{ exceptionId: exception.id }}
                      submitLabel="Update"
                      variant="secondary"
                      className="flex flex-wrap items-center gap-2"
                    >
                      <select name="status" defaultValue="resolved" className={compactInputClass} aria-label="New status">
                        <option value="in_review">Mark in review</option>
                        <option value="resolved">Resolve</option>
                        <option value="dismissed">Dismiss</option>
                      </select>
                      <input
                        name="resolutionNotes"
                        maxLength={2000}
                        placeholder="Resolution notes (required to resolve or dismiss)"
                        className={`${compactInputClass} w-80 max-w-full`}
                        aria-label="Resolution notes"
                      />
                    </PartnerActionForm>
                  ) : (
                    <p className="font-sans text-xs text-gray-muted">
                      {financial
                        ? "Needs finance or founder access to resolve."
                        : "Needs operations or founder access to resolve."}
                    </p>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
