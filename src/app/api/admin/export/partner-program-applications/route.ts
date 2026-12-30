import { NextResponse } from "next/server";
import { csvResponse, requireAdminExportAccess } from "@/lib/admin/admin-export";
import { formatDate } from "@/lib/admin/admin-format";
import { PartnerProgramStorageError } from "@/lib/partner/partner-program-application";
import { listPartnerProgramApplications } from "@/lib/partner/partner-program-application-admin";
import { getPartnerProgramApplication } from "@/lib/partner/partner-program-application-admin";
import {
  partnerApplicationActivityLabel,
  partnerApplicationChannelLabel,
} from "@/lib/partner/partner-program-application-options";

export async function GET() {
  const denied = await requireAdminExportAccess();
  if (denied) return denied;

  let list: Awaited<ReturnType<typeof listPartnerProgramApplications>>;
  try {
    list = await listPartnerProgramApplications();
  } catch (error) {
    if (error instanceof PartnerProgramStorageError) {
      return NextResponse.json({ error: "Applications are not available." }, { status: 503 });
    }
    throw error;
  }
  const details = await Promise.all(list.map((row) => getPartnerProgramApplication(row.id)));

  return csvResponse(
    "ivara-hous-partner-program-applications.csv",
    [
      "Reference",
      "Name",
      "Email",
      "Country",
      "Activities",
      "Channels",
      "Submitted",
      "Status",
      "Privacy consent",
      "Marketing consent",
      "Sponsor reference",
      "Notes",
      "Staff notification",
      "Applicant receipt",
    ],
    details.flatMap((row) =>
      row
        ? [[
            row.reference,
            row.fullName,
            row.email,
            row.countryName,
            row.activities.map(partnerApplicationActivityLabel).join("; "),
            row.channels.map(partnerApplicationChannelLabel).join("; "),
            formatDate(row.submittedAt),
            row.status,
            formatDate(row.privacyAcceptedAt),
            row.marketingOptIn ? "yes" : "no",
            row.sponsorReference ?? "",
            row.internalNotes,
            row.staffNotificationStatus,
            row.applicantReceiptStatus,
          ]]
        : []
    )
  );
}
