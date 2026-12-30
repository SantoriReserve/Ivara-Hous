import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PartnerAccessDenied } from "@/components/admin/partners/PartnerAccessDenied";
import { filterInputClass } from "@/components/admin/partners/partner-admin-ui";
import { formatDateTime } from "@/lib/admin/admin-format";
import { ROUTES } from "@/lib/constants";
import { getPartnerAdminAccess } from "@/lib/partner/partner-admin-auth";
import {
  listAdminAuditEvents,
  loadOrNull,
  type AdminAuditEvent,
} from "@/lib/partner/partner-admin-repository";
import { canViewPartnerAudit } from "@/lib/partner/partner-roles";

type PageProps = { searchParams: Promise<{ action?: string; entity?: string }> };

export default async function AdminPartnerAuditPage({ searchParams }: PageProps) {
  const { roles } = await getPartnerAdminAccess();
  if (!canViewPartnerAudit(roles)) {
    return <PartnerAccessDenied area="Audit log" need="audit" />;
  }

  const params = await searchParams;
  const action = params.action?.trim().slice(0, 60) || undefined;
  const entity = params.entity?.trim().slice(0, 60) || undefined;
  const loaded = await loadOrNull("audit events", () =>
    listAdminAuditEvents({ action, entityType: entity })
  );

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Partner Platform"
        title="Audit Log"
        description="Most recent 200 partner platform events. Emails are masked and credential-like fields (codes, tokens, references, account details) are removed from this view."
      />

      <form method="get" action={ROUTES.adminPartnersAudit} className="flex flex-wrap items-end gap-3 border border-black/10 p-4">
        <label className="space-y-1">
          <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
            Action starts with
          </span>
          <input name="action" defaultValue={action ?? ""} placeholder="e.g. commission." className={`${filterInputClass} w-56`} />
        </label>
        <label className="space-y-1">
          <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
            Entity type
          </span>
          <input name="entity" defaultValue={entity ?? ""} placeholder="e.g. partner" className={`${filterInputClass} w-48`} />
        </label>
        <button
          type="submit"
          className="border border-black bg-black px-4 py-2 font-sans text-xs uppercase tracking-nav text-white transition-colors hover:bg-white hover:text-black"
        >
          Filter
        </button>
      </form>

      {loaded === null ? (
        <p className="border border-red-700/30 bg-red-50 px-3 py-2 font-sans text-xs text-red-800">
          Could not load the audit log. Check that the partner platform migration has been applied.
        </p>
      ) : null}

      <AdminDataTable<AdminAuditEvent>
        rows={loaded ?? []}
        emptyMessage="No audit events match."
        columns={[
          { key: "when", header: "When", render: (row) => formatDateTime(row.createdAt) },
          {
            key: "action",
            header: "Action",
            render: (row) => <span className="font-mono text-xs">{row.action}</span>,
          },
          {
            key: "entity",
            header: "Entity",
            render: (row) => (
              <div className="text-xs">
                <p>{row.entityType.replace(/_/g, " ")}</p>
                {row.entityId ? (
                  <p className="font-mono text-[10px] text-gray-muted">{row.entityId.slice(0, 12)}</p>
                ) : null}
              </div>
            ),
          },
          { key: "actor", header: "Actor", render: (row) => row.actor ?? "system" },
          {
            key: "details",
            header: "Details",
            render: (row) =>
              row.details ? (
                <code className="block max-w-md break-words font-mono text-[11px] text-gray-mid">
                  {row.details}
                </code>
              ) : (
                "—"
              ),
          },
        ]}
      />
    </div>
  );
}
