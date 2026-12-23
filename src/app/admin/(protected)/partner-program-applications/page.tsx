import Link from "next/link";
import { AdminExportLink } from "@/components/admin/AdminExportLink";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { formatDate } from "@/lib/admin/admin-format";
import { ROUTES } from "@/lib/constants";
import {
  PartnerProgramStorageError,
} from "@/lib/partner/partner-program-application";
import { listPartnerProgramApplications } from "@/lib/partner/partner-program-application-admin";

export const metadata = { title: "Partner applications" };

const STATUS_LABELS: Record<string, string> = {
  new: "New",
  reviewing: "Reviewing",
  accepted: "Accepted",
  declined: "Declined",
  registered: "Registered",
};

type PageProps = {
  searchParams: Promise<{ q?: string }>;
};

export default async function PartnerProgramApplicationsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const query = params.q ?? "";
  let rows: Awaited<ReturnType<typeof listPartnerProgramApplications>> = [];
  let notice: string | null = null;
  try {
    rows = await listPartnerProgramApplications(query);
  } catch (error) {
    notice =
      error instanceof PartnerProgramStorageError
        ? "Partner applications are not available until the application table is created."
        : "Partner applications could not be loaded.";
  }
  const unread = rows.filter((row) => row.status === "new" && !row.viewedAt).length;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Partner Program"
        title="Partner registrations"
        description="Partner registrations and legacy applications from the public partner page. Self-service registrations do not need manual acceptance. Status changes do not activate earning."
        actions={<AdminExportLink href="/api/admin/export/partner-program-applications" label="Export CSV" />}
      />
      <form className="flex flex-col gap-3 sm:flex-row" action={ROUTES.adminPartnerProgramApplications}>
        <input
          name="q"
          defaultValue={query}
          placeholder="Search name, email, country, or reference"
          className="luxury-input"
        />
        <button type="submit" className="border border-black px-5 py-3 font-sans text-xs uppercase tracking-nav">
          Search
        </button>
      </form>
      <p className="font-sans text-sm text-gray-mid">{unread} unread new application{unread === 1 ? "" : "s"}.</p>
      {notice ? <p className="font-sans text-sm text-black">{notice}</p> : null}
      <div className="overflow-x-auto border border-black/10 bg-white">
        <table className="w-full min-w-[48rem] border-collapse text-left font-sans text-sm">
          <thead>
            <tr className="border-b border-black/15 text-gray-mid">
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Country</th>
              <th className="px-4 py-3 font-medium">Submitted</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Notice</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-gray-mid">
                  No applications stored yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-black/10 align-top">
                  <td className="px-4 py-4">
                    <Link href={`${ROUTES.adminPartnerProgramApplications}/${row.id}`} className="text-black underline underline-offset-4">
                      {row.fullName}
                    </Link>
                    {row.status === "new" && !row.viewedAt ? (
                      <span className="ml-2 font-sans text-[10px] uppercase tracking-nav text-black">Unread</span>
                    ) : null}
                    <div className="mt-1 text-xs text-gray-mid">{row.reference}</div>
                    <div className="mt-1 text-[10px] uppercase tracking-nav text-gray-mid">
                      {row.entryKind === "registration" ? "New partner registration" : "Legacy application"}
                    </div>
                  </td>
                  <td className="px-4 py-4">{row.email}</td>
                  <td className="px-4 py-4">{row.countryName}</td>
                  <td className="px-4 py-4">{formatDate(row.submittedAt)}</td>
                  <td className="px-4 py-4">{STATUS_LABELS[row.status] ?? row.status}</td>
                  <td className="px-4 py-4">{row.staffNotificationStatus}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
