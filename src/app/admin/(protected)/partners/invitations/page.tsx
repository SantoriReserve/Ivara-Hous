import Link from "next/link";
import {
  createInvitationAction,
  revokeInvitationAction,
} from "@/app/actions/partner-admin-actions";
import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PartnerAccessDenied } from "@/components/admin/partners/PartnerAccessDenied";
import { PartnerActionForm } from "@/components/admin/partners/PartnerActionForm";
import {
  StatusPill,
  filterInputClass,
  type PillTone,
} from "@/components/admin/partners/partner-admin-ui";
import { formatDate } from "@/lib/admin/admin-format";
import { parseIncludeTestData, withTestDataQuery } from "@/lib/admin/admin-test-data";
import { ROUTES } from "@/lib/constants";
import { getPartnerAdminAccess } from "@/lib/partner/partner-admin-auth";
import {
  listAdminInvitations,
  loadOrNull,
  type AdminInvitation,
} from "@/lib/partner/partner-admin-repository";
import { getPartnerEnrollmentStatusLabel } from "@/lib/partner/partner-config";
import { canManagePartners } from "@/lib/partner/partner-roles";

type PageProps = { searchParams: Promise<{ status?: string; includeTestData?: string }> };

const FILTERS = ["pending", "accepted", "revoked", "expired"] as const;

const TONES: Record<AdminInvitation["effectiveStatus"], PillTone> = {
  pending: "info",
  accepted: "good",
  revoked: "bad",
  expired: "warn",
};

export default async function AdminPartnerInvitationsPage({ searchParams }: PageProps) {
  const { roles } = await getPartnerAdminAccess();
  if (!canManagePartners(roles)) {
    return <PartnerAccessDenied area="Invitations" need="partners" />;
  }

  const params = await searchParams;
  const includeTestData = parseIncludeTestData(params.includeTestData);
  const filter = FILTERS.find((value) => value === params.status);
  const loaded = await loadOrNull("invitations", () => listAdminInvitations());
  const all = loaded ?? [];
  // "expired" is derived (pending past expiry), so filter on the effective status here.
  const invitations = filter ? all.filter((row) => row.effectiveStatus === filter) : all;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Partner Platform"
        title="Invitations"
        description={`${getPartnerEnrollmentStatusLabel()} Codes are shown to staff only; share them privately.`}
      />

      <section className="space-y-4 border border-black/10 p-6" aria-labelledby="create-invitation">
        <h3 id="create-invitation" className="font-serif text-2xl text-black">
          Create invitation code
        </h3>
        <PartnerActionForm
          action={createInvitationAction}
          submitLabel="Create code"
          resetOnSuccess
          className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-5"
        >
          <label className="space-y-1">
            <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
              Invitee email (optional)
            </span>
            <input name="email" type="email" maxLength={254} className={`${filterInputClass} w-full`} />
          </label>
          <label className="space-y-1">
            <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
              Sponsor referral code
            </span>
            <input
              name="sponsorReferralCode"
              maxLength={40}
              placeholder="Optional"
              className={`${filterInputClass} w-full`}
            />
          </label>
          <label className="space-y-1">
            <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
              Expires in (days)
            </span>
            <input
              name="expiresInDays"
              type="number"
              min={1}
              max={365}
              defaultValue={30}
              className={`${filterInputClass} w-full`}
            />
          </label>
          <label className="space-y-1">
            <span className="block font-sans text-[10px] uppercase tracking-nav text-gray-muted">
              Internal note
            </span>
            <input name="note" maxLength={500} className={`${filterInputClass} w-full`} />
          </label>
        </PartnerActionForm>
        <p className="font-sans text-xs text-gray-mid">
          A bound email restricts the code to that address. A sponsor places the new partner in that
          partner&apos;s upline.
        </p>
      </section>

      <nav className="flex flex-wrap gap-3 font-sans text-xs uppercase tracking-nav" aria-label="Filter invitations">
        <Link
          href={withTestDataQuery(ROUTES.adminPartnersInvitations, includeTestData)}
          className={filter ? "text-gray-mid hover:text-black" : "text-black underline"}
        >
          All
        </Link>
        {FILTERS.map((value) => (
          <Link
            key={value}
            href={withTestDataQuery(`${ROUTES.adminPartnersInvitations}?status=${value}`, includeTestData)}
            className={filter === value ? "text-black underline" : "text-gray-mid hover:text-black"}
          >
            {value}
          </Link>
        ))}
      </nav>

      {loaded === null ? (
        <p className="border border-red-700/30 bg-red-50 px-3 py-2 font-sans text-xs text-red-800">
          Could not load invitations. Check that the partner platform migration has been applied.
        </p>
      ) : null}

      <AdminDataTable<AdminInvitation>
        rows={invitations}
        emptyMessage="No invitations yet."
        columns={[
          {
            key: "code",
            header: "Code",
            render: (row) => <span className="select-all font-mono text-xs">{row.code}</span>,
          },
          {
            key: "status",
            header: "Status",
            render: (row) => (
              <StatusPill label={row.effectiveStatus} tone={TONES[row.effectiveStatus]} />
            ),
          },
          { key: "email", header: "Bound Email", render: (row) => row.email ?? "Anyone" },
          { key: "sponsor", header: "Sponsor", render: (row) => row.sponsorName ?? "—" },
          { key: "note", header: "Note", render: (row) => row.note ?? "—" },
          { key: "created", header: "Created", render: (row) => formatDate(row.createdAt) },
          {
            key: "expires",
            header: "Expires / Accepted",
            render: (row) =>
              row.acceptedAt
                ? `Accepted ${formatDate(row.acceptedAt)}`
                : row.expiresAt
                  ? formatDate(row.expiresAt)
                  : "Never",
          },
          {
            key: "actions",
            header: "Actions",
            render: (row) =>
              row.status === "pending" ? (
                <PartnerActionForm
                  action={revokeInvitationAction}
                  fields={{ invitationId: row.id }}
                  submitLabel="Revoke"
                  variant="danger"
                  confirmMessage="Revoke this invitation code? It can no longer be used to register."
                />
              ) : (
                "—"
              ),
          },
        ]}
      />
    </div>
  );
}
