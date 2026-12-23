import {
  PARTNER_APPLICATION_STATUSES,
  PartnerProgramStorageError,
  partnerProgramStorageClient,
  type PartnerApplicationStatus,
} from "@/lib/partner/partner-program-application";
import type { NotificationState } from "@/lib/partner/partner-program-application-mail";

export type PartnerApplicationListItem = {
  id: string;
  reference: string;
  fullName: string;
  email: string;
  countryName: string;
  status: PartnerApplicationStatus;
  entryKind: "application" | "registration";
  submittedAt: string;
  viewedAt: string | null;
  staffNotificationStatus: NotificationState;
  applicantReceiptStatus: NotificationState;
};

export type PartnerApplicationEvent = {
  id: string;
  actorEmail: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  createdAt: string;
};

export type PartnerApplicationDetail = PartnerApplicationListItem & {
  countryCode: string;
  channels: string[];
  activities: string[];
  privacyAcceptedAt: string;
  marketingOptIn: boolean;
  marketingConsentAt: string | null;
  sponsorReference: string | null;
  sponsorKind: string | null;
  internalNotes: string;
  staffNotificationAttempts: number;
  staffNotificationError: string | null;
  staffNotificationSentAt: string | null;
  staffNotificationProviderId: string | null;
  applicantReceiptAttempts: number;
  applicantReceiptError: string | null;
  applicantReceiptSentAt: string | null;
  applicantReceiptProviderId: string | null;
  events: PartnerApplicationEvent[];
};

/** Compatible with pre-017 schemas that lack entry_kind. */
const LIST_COLUMNS =
  "id, reference, full_name, email, country_name, status, submitted_at, viewed_at, staff_notification_status, applicant_receipt_status";

function resolveEntryKind(row: Record<string, unknown>): "application" | "registration" {
  if (row.entry_kind === "registration") return "registration";
  if (row.entry_kind === "application") return "application";
  const reference = String(row.reference ?? "");
  if (reference.startsWith("IPR-") || row.status === "registered") return "registration";
  return "application";
}

function mapList(row: Record<string, unknown>): PartnerApplicationListItem {
  return {
    id: String(row.id),
    reference: String(row.reference),
    fullName: String(row.full_name),
    email: String(row.email),
    countryName: String(row.country_name),
    status: row.status as PartnerApplicationStatus,
    entryKind: resolveEntryKind(row),
    submittedAt: String(row.submitted_at),
    viewedAt: row.viewed_at ? String(row.viewed_at) : null,
    staffNotificationStatus: row.staff_notification_status as NotificationState,
    applicantReceiptStatus: row.applicant_receipt_status as NotificationState,
  };
}

export async function countNewPartnerProgramApplications(): Promise<number> {
  const { count, error } = await partnerProgramStorageClient()
    .from("partner_program_applications")
    .select("id", { count: "exact", head: true })
    .eq("status", "new")
    .is("viewed_at", null);
  if (error) throw new PartnerProgramStorageError(error.message);
  return count ?? 0;
}

export async function listPartnerProgramApplications(query = ""): Promise<PartnerApplicationListItem[]> {
  const { data, error } = await partnerProgramStorageClient()
    .from("partner_program_applications")
    .select(LIST_COLUMNS)
    .order("submitted_at", { ascending: false })
    .limit(500);
  if (error) throw new PartnerProgramStorageError(error.message);
  const needle = query.trim().toLowerCase();
  return (data ?? [])
    .map((row) => mapList(row as Record<string, unknown>))
    .filter((row) => {
      if (!needle) return true;
      return [row.fullName, row.email, row.countryName, row.reference, row.status].some((value) =>
        value.toLowerCase().includes(needle)
      );
    });
}

export async function getPartnerProgramApplication(id: string): Promise<PartnerApplicationDetail | null> {
  const supabase = partnerProgramStorageClient();
  const { data, error } = await supabase
    .from("partner_program_applications")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new PartnerProgramStorageError(error.message);
  if (!data) return null;

  const { data: events, error: eventError } = await supabase
    .from("partner_program_application_events")
    .select("id, actor_email, action, from_status, to_status, note, created_at")
    .eq("application_id", id)
    .order("created_at", { ascending: false });
  if (eventError) throw new PartnerProgramStorageError(eventError.message);

  const row = data as Record<string, unknown>;
  return {
    ...mapList(row),
    countryCode: String(row.country_code),
    channels: (row.channels as string[]) ?? [],
    activities: (row.activities as string[]) ?? [],
    privacyAcceptedAt: String(row.privacy_accepted_at),
    marketingOptIn: Boolean(row.marketing_opt_in),
    marketingConsentAt: row.marketing_consent_at ? String(row.marketing_consent_at) : null,
    sponsorReference: row.sponsor_reference ? String(row.sponsor_reference) : null,
    sponsorKind: row.sponsor_kind ? String(row.sponsor_kind) : null,
    internalNotes: String(row.internal_notes ?? ""),
    staffNotificationAttempts: Number(row.staff_notification_attempts ?? 0),
    staffNotificationError: row.staff_notification_error ? String(row.staff_notification_error) : null,
    staffNotificationSentAt: row.staff_notification_sent_at ? String(row.staff_notification_sent_at) : null,
    staffNotificationProviderId: row.staff_notification_provider_id ? String(row.staff_notification_provider_id) : null,
    applicantReceiptAttempts: Number(row.applicant_receipt_attempts ?? 0),
    applicantReceiptError: row.applicant_receipt_error ? String(row.applicant_receipt_error) : null,
    applicantReceiptSentAt: row.applicant_receipt_sent_at ? String(row.applicant_receipt_sent_at) : null,
    applicantReceiptProviderId: row.applicant_receipt_provider_id ? String(row.applicant_receipt_provider_id) : null,
    events: (events ?? []).map((event) => ({
      id: String(event.id),
      actorEmail: String(event.actor_email),
      action: String(event.action),
      fromStatus: event.from_status ? String(event.from_status) : null,
      toStatus: event.to_status ? String(event.to_status) : null,
      note: event.note ? String(event.note) : null,
      createdAt: String(event.created_at),
    })),
  };
}

export async function markPartnerProgramApplicationViewed(id: string, actorEmail: string): Promise<void> {
  const supabase = partnerProgramStorageClient();
  const { data, error } = await supabase
    .from("partner_program_applications")
    .update({ viewed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id)
    .is("viewed_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw new PartnerProgramStorageError(error.message);
  if (!data) return;
  await supabase.from("partner_program_application_events").insert({
    application_id: id,
    actor_email: actorEmail,
    action: "viewed",
    note: "Opened in admin. Status was not changed.",
  });
}

export function isPartnerApplicationStatus(value: string): value is PartnerApplicationStatus {
  return (PARTNER_APPLICATION_STATUSES as readonly string[]).includes(value);
}

export async function updatePartnerProgramApplicationStatus(input: {
  id: string;
  status: PartnerApplicationStatus;
  actorEmail: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = partnerProgramStorageClient();
  const { data: current, error: readError } = await supabase
    .from("partner_program_applications")
    .select("status")
    .eq("id", input.id)
    .maybeSingle();
  if (readError || !current) return { ok: false, error: "Application not found." };
  if (current.status === input.status) return { ok: true };

  const { error } = await supabase
    .from("partner_program_applications")
    .update({ status: input.status, updated_at: new Date().toISOString() })
    .eq("id", input.id);
  if (error) return { ok: false, error: "The status could not be saved." };

  await supabase.from("partner_program_application_events").insert({
    application_id: input.id,
    actor_email: input.actorEmail,
    action: "status",
    from_status: current.status,
    to_status: input.status,
    note: "Status changed. No earning account was activated and no acceptance email was sent.",
  });
  return { ok: true };
}

export async function addPartnerProgramApplicationNote(input: {
  id: string;
  note: string;
  actorEmail: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const note = input.note.trim();
  if (note.length < 1 || note.length > 4000) return { ok: false, error: "Enter a note." };
  const supabase = partnerProgramStorageClient();
  const { error } = await supabase
    .from("partner_program_applications")
    .update({ internal_notes: note, updated_at: new Date().toISOString() })
    .eq("id", input.id);
  if (error) return { ok: false, error: "The note could not be saved." };
  await supabase.from("partner_program_application_events").insert({
    application_id: input.id,
    actor_email: input.actorEmail,
    action: "note",
    note,
  });
  return { ok: true };
}
