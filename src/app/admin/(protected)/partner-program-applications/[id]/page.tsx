import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addPartnerApplicationNoteAction,
  retryPartnerApplicationNotificationsAction,
  updatePartnerApplicationStatusAction,
} from "@/app/actions/partner-program-application-admin-actions";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { formatDate } from "@/lib/admin/admin-format";
import { requireAdminUser } from "@/lib/admin/admin-auth";
import { ROUTES } from "@/lib/constants";
import { PartnerProgramStorageError } from "@/lib/partner/partner-program-application";
import {
  getPartnerProgramApplication,
  markPartnerProgramApplicationViewed,
} from "@/lib/partner/partner-program-application-admin";
import {
  partnerApplicationActivityLabel,
  partnerApplicationChannelLabel,
} from "@/lib/partner/partner-program-application-options";

const STATUSES = [
  { value: "new", label: "New" },
  { value: "reviewing", label: "Reviewing" },
  { value: "accepted", label: "Accepted" },
  { value: "declined", label: "Declined" },
  { value: "registered", label: "Registered" },
] as const;

export default async function PartnerProgramApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireAdminUser();
  let application: Awaited<ReturnType<typeof getPartnerProgramApplication>> = null;
  try {
    application = await getPartnerProgramApplication(id);
    if (application) await markPartnerProgramApplicationViewed(id, session.email);
  } catch (error) {
    if (error instanceof PartnerProgramStorageError) {
      return <p className="font-sans text-sm">Partner applications are not available until the application table is created.</p>;
    }
    throw error;
  }
  if (!application) notFound();

  return (
    <div className="space-y-10">
      <AdminPageHeader
        eyebrow={application.reference}
        title={application.fullName}
        description={
          application.entryKind === "registration"
            ? "New partner registration. No manual acceptance email is required. This record does not activate commission earning."
            : "Legacy application record. Status changes do not activate earning or send an acceptance email."
        }
        actions={
          <Link href={ROUTES.adminPartnerProgramApplications} className="font-sans text-sm underline underline-offset-4">
            All registrations
          </Link>
        }
      />

      <dl className="grid gap-6 border border-black/10 bg-white p-6 sm:grid-cols-2">
        <Field
          label="Record type"
          value={application.entryKind === "registration" ? "New partner registration" : "Legacy application"}
        />
        <Field label="Email" value={application.email} />
        <Field label="Country" value={`${application.countryName} (${application.countryCode})`} />
        <Field label="Submitted" value={formatDate(application.submittedAt)} />
        <Field label="Reference" value={application.reference} />
        <Field label="Activities" value={application.activities.map(partnerApplicationActivityLabel).join(", ")} />
        <Field label="Channels" value={application.channels.map(partnerApplicationChannelLabel).join(", ")} />
        <Field label="Privacy consent" value={formatDate(application.privacyAcceptedAt)} />
        <Field
          label="Marketing consent"
          value={application.marketingOptIn ? `Yes, ${formatDate(application.marketingConsentAt)}` : "No"}
        />
        <Field
          label="Sponsor reference"
          value={
            application.sponsorReference
              ? `${application.sponsorReference} (${application.sponsorKind ?? "recorded"})`
              : "None"
          }
        />
        <Field label="Staff notification" value={notificationLabel(application.staffNotificationStatus, application.staffNotificationError, application.staffNotificationProviderId)} />
        <Field label="Applicant receipt" value={notificationLabel(application.applicantReceiptStatus, application.applicantReceiptError, application.applicantReceiptProviderId)} />
      </dl>

      <form action={updatePartnerApplicationStatusAction} className="space-y-4 border border-black/10 p-6">
        <h2 className="font-serif text-2xl">Status</h2>
        <p className="font-sans text-sm text-gray-mid">
          {application.entryKind === "registration"
            ? "Registered means the partner created an account through self-service registration. Ordinary registrations do not need a separate acceptance email."
            : "Accepted here means a legacy application was reviewed. It does not create a partner account or send an acceptance email."}
        </p>
        <input type="hidden" name="id" value={application.id} />
        <select name="status" defaultValue={application.status} className="luxury-input max-w-xs">
          {STATUSES.map((status) => (
            <option key={status.value} value={status.value}>
              {status.label}
            </option>
          ))}
        </select>
        <button type="submit" className="block border border-black px-5 py-3 font-sans text-xs uppercase tracking-nav">
          Save status
        </button>
      </form>

      <form action={addPartnerApplicationNoteAction} className="space-y-4 border border-black/10 p-6">
        <h2 className="font-serif text-2xl">Internal note</h2>
        <input type="hidden" name="id" value={application.id} />
        <textarea name="note" defaultValue={application.internalNotes} rows={4} className="luxury-input min-h-32" />
        <button type="submit" className="border border-black px-5 py-3 font-sans text-xs uppercase tracking-nav">
          Save note
        </button>
      </form>

      <form action={retryPartnerApplicationNotificationsAction} className="border border-black/10 p-6">
        <h2 className="font-serif text-2xl">Notifications</h2>
        <p className="mt-3 font-sans text-sm text-gray-mid">
          Retry sends only the original staff alert and applicant receipt. It does not send an acceptance.
        </p>
        <input type="hidden" name="id" value={application.id} />
        <button type="submit" className="mt-4 border border-black px-5 py-3 font-sans text-xs uppercase tracking-nav">
          Retry failed notifications
        </button>
      </form>

      <section>
        <h2 className="font-serif text-2xl">History</h2>
        <ol className="mt-4 space-y-4">
          {application.events.length === 0 ? <li className="font-sans text-sm text-gray-mid">No history yet.</li> : null}
          {application.events.map((event) => (
            <li key={event.id} className="border-b border-black/10 pb-4 font-sans text-sm">
              <p className="text-black">
                {event.action}
                {event.fromStatus && event.toStatus ? `: ${event.fromStatus} to ${event.toStatus}` : ""}
              </p>
              <p className="text-gray-mid">
                {event.actorEmail} · {formatDate(event.createdAt)}
              </p>
              {event.note ? <p className="mt-2">{event.note}</p> : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-sans text-xs uppercase tracking-nav text-gray-mid">{label}</dt>
      <dd className="mt-2 font-sans text-sm text-black">{value}</dd>
    </div>
  );
}

function notificationLabel(status: string, error: string | null, providerId: string | null): string {
  if (status === "sent" && providerId) return `Sent (${providerId})`;
  if (status === "sent") return "Sent without a provider confirmation";
  if (status === "failed") return `Failed${error ? `: ${error}` : ""}`;
  if (status === "sending") return "Sending";
  return "Pending";
}
