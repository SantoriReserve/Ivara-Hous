import { ROUTES } from "@/lib/constants";
import { escapeHtml } from "@/lib/email/escape-html";
import { isEmailConfigured } from "@/lib/email/env";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { renderBrandedEmail } from "@/lib/email/templates";
import {
  partnerApplicationActivityLabel,
  partnerApplicationChannelLabel,
} from "@/lib/partner/partner-program-application-options";
import { partnerProgramStorageClient } from "@/lib/partner/partner-program-application";
import { getSiteUrl } from "@/lib/stripe";

export type NotificationChannel = "staff" | "applicant";
export type NotificationState = "pending" | "sending" | "sent" | "failed";

export type ApplicationNotificationRecord = {
  id: string;
  reference: string;
  fullName: string;
  email: string;
  countryName: string;
  activities: string[];
  channels: string[];
  submittedAt: string;
  staffNotificationStatus: NotificationState;
  staffNotificationAttempts: number;
  applicantReceiptStatus: NotificationState;
  applicantReceiptAttempts: number;
  updatedAt: string | null;
};

export type NotificationSendResult = {
  sent: boolean;
  providerId: string | null;
  reason?: string;
};

const AUTOMATIC_ATTEMPT_LIMIT = 5;

const STALE_SENDING_MS = 10 * 60 * 1000;

export function notificationCanBeClaimed(
  status: NotificationState,
  attempts: number,
  explicit: boolean,
  updatedAt?: string | null
): boolean {
  if (status === "sent") return false;
  if (status === "sending") {
    if (!updatedAt) return false;
    return Date.now() - new Date(updatedAt).getTime() > STALE_SENDING_MS;
  }
  if (explicit) return status === "pending" || status === "failed";
  return (status === "pending" || status === "failed") && attempts < AUTOMATIC_ATTEMPT_LIMIT;
}

/** A provider id is the confirmation. A local "sent" flag without one stays failed. */
export function providerConfirmed(result: NotificationSendResult): boolean {
  return result.sent === true && Boolean(result.providerId);
}

export function applicationEmailReadiness(): { ok: true } | { ok: false; reason: string } {
  if (!isEmailConfigured()) return { ok: false, reason: "RESEND_API_KEY is not configured." };
  if (!process.env.EMAIL_FROM?.trim()) return { ok: false, reason: "EMAIL_FROM is not configured." };
  return { ok: true };
}

export function resolveStaffNotificationRecipient(): { ok: true; email: string } | { ok: false; reason: string } {
  const owner = process.env.OWNER_NOTIFICATION_EMAIL?.trim();
  const support = process.env.SUPPORT_EMAIL?.trim();
  const email = owner || support || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, reason: "Set SUPPORT_EMAIL or OWNER_NOTIFICATION_EMAIL before staff notifications can be sent." };
  }
  return { ok: true, email };
}

function statusColumn(channel: NotificationChannel): "staff_notification_status" | "applicant_receipt_status" {
  return channel === "staff" ? "staff_notification_status" : "applicant_receipt_status";
}

function attemptsColumn(channel: NotificationChannel): "staff_notification_attempts" | "applicant_receipt_attempts" {
  return channel === "staff" ? "staff_notification_attempts" : "applicant_receipt_attempts";
}

function adminApplicationUrl(id: string): string {
  return `${getSiteUrl().replace(/\/$/, "")}${ROUTES.adminPartnerProgramApplications}/${id}`;
}

function renderRows(rows: Array<{ label: string; value: string }>): string {
  return rows
    .map(
      (row) =>
        `<p style="margin:0 0 12px;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#2a2a2a;"><strong>${escapeHtml(row.label)}</strong><br>${escapeHtml(row.value || "—")}</p>`
    )
    .join("");
}

export function buildStaffNotification(record: ApplicationNotificationRecord): { subject: string; html: string } {
  const activities = record.activities.map(partnerApplicationActivityLabel).join(", ");
  return {
    subject: `Partner application ${record.reference} — ${record.fullName}`,
    html: renderBrandedEmail({
      eyebrow: "Partner Program",
      preheader: `${record.fullName} applied to the Ivara Partner Program.`,
      headline: "New partner application",
      bodyHtml: renderRows([
        { label: "Name", value: record.fullName },
        { label: "Email", value: record.email },
        { label: "Country", value: record.countryName },
        { label: "Activities", value: activities },
        { label: "Channels", value: record.channels.map(partnerApplicationChannelLabel).join(", ") },
        { label: "Submitted", value: record.submittedAt },
        { label: "Reference", value: record.reference },
      ]),
      ctaLabel: "Open application",
      ctaUrl: adminApplicationUrl(record.id),
      footerNote: "This alert does not accept the application or activate commission earning.",
    }),
  };
}

export function buildApplicantReceipt(record: ApplicationNotificationRecord): { subject: string; html: string } {
  return {
    subject: `Your Ivara Partner Program application ${record.reference}`,
    html: renderBrandedEmail({
      eyebrow: "Ivara Partner Program",
      preheader: "Your application has been received.",
      headline: "Your application has been received.",
      bodyHtml: renderRows([
        { label: "Reference", value: record.reference },
        { label: "Name", value: record.fullName },
      ]) +
        `<p style="margin:16px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.7;color:#3d3d3d;">Ivara Hous will review this application. Submitting it does not activate commission earning, and this message is not an acceptance.</p>`,
      footerNote: "This receipt is about your application only. It is not a marketing subscription.",
    }),
  };
}

async function claimChannel(
  id: string,
  channel: NotificationChannel,
  attempts: number
): Promise<boolean> {
  const supabase = partnerProgramStorageClient();
  const { data, error } = await supabase
    .from("partner_program_applications")
    .update({
      [statusColumn(channel)]: "sending",
      [attemptsColumn(channel)]: attempts + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .in(statusColumn(channel), ["pending", "failed"])
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("[partner-program-application] notification claim failed");
    return false;
  }
  return Boolean(data);
}

async function markChannel(
  id: string,
  channel: NotificationChannel,
  result: NotificationSendResult
): Promise<NotificationState> {
  const confirmed = providerConfirmed(result);
  const status: NotificationState = confirmed ? "sent" : "failed";
  const prefix = channel === "staff" ? "staff_notification" : "applicant_receipt";
  const supabase = partnerProgramStorageClient();
  const { error } = await supabase
    .from("partner_program_applications")
    .update({
      [`${prefix}_status`]: status,
      [`${prefix}_error`]: confirmed ? null : result.reason || "The email provider did not confirm delivery.",
      [`${prefix}_provider_id`]: confirmed ? result.providerId : null,
      [`${prefix}_sent_at`]: confirmed ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq(`${prefix}_status`, "sending");
  if (error) console.error("[partner-program-application] notification update failed");
  return status;
}

export async function deliverApplicationChannel(
  record: ApplicationNotificationRecord,
  channel: NotificationChannel,
  explicit = false
): Promise<NotificationState> {
  const status = channel === "staff" ? record.staffNotificationStatus : record.applicantReceiptStatus;
  const attempts = channel === "staff" ? record.staffNotificationAttempts : record.applicantReceiptAttempts;
  if (!notificationCanBeClaimed(status, attempts, explicit, record.updatedAt)) return status;
  if (status === "sending") {
    await markChannel(record.id, channel, {
      sent: false,
      providerId: null,
      reason: "The previous send did not finish and was released for retry.",
    });
  }

  const readiness = applicationEmailReadiness();
  if (!readiness.ok) return markUnclaimedFailure(record.id, channel, attempts, readiness.reason);
  if (channel === "staff") {
    const recipient = resolveStaffNotificationRecipient();
    if (!recipient.ok) return markUnclaimedFailure(record.id, channel, attempts, recipient.reason);
  }

  const claimed = await claimChannel(record.id, channel, attempts);
  if (!claimed) return status === "sending" ? "sending" : status;

  const message = channel === "staff" ? buildStaffNotification(record) : buildApplicantReceipt(record);
  const recipient = channel === "staff" ? resolveStaffNotificationRecipient() : { ok: true as const, email: record.email };
  if (!recipient.ok) {
    return markChannel(record.id, channel, { sent: false, providerId: null, reason: recipient.reason });
  }

  const sent = await sendBrandedEmail({
    to: recipient.email,
    subject: message.subject,
    html: message.html,
    emailType: channel === "staff" ? "partner_program_application_staff" : "partner_program_application_receipt",
    replyTo: channel === "staff" ? record.email : undefined,
  });
  return markChannel(record.id, channel, {
    sent: sent.sent,
    providerId: sent.sent ? sent.resendId : null,
    reason: sent.sent ? undefined : sent.reason,
  });
}

async function markUnclaimedFailure(
  id: string,
  channel: NotificationChannel,
  attempts: number,
  reason: string
): Promise<NotificationState> {
  const prefix = channel === "staff" ? "staff_notification" : "applicant_receipt";
  const supabase = partnerProgramStorageClient();
  await supabase
    .from("partner_program_applications")
    .update({
      [`${prefix}_status`]: "failed",
      [`${prefix}_attempts`]: attempts + 1,
      [`${prefix}_error`]: reason,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .in(`${prefix}_status`, ["pending", "failed"]);
  return "failed";
}

const NOTIFICATION_COLUMNS =
  "id, reference, full_name, email, country_name, activities, channels, submitted_at, updated_at, staff_notification_status, staff_notification_attempts, applicant_receipt_status, applicant_receipt_attempts";

export function mapNotificationRecord(row: Record<string, unknown>): ApplicationNotificationRecord {
  return {
    id: String(row.id),
    reference: String(row.reference),
    fullName: String(row.full_name),
    email: String(row.email),
    countryName: String(row.country_name),
    activities: (row.activities as string[]) ?? [],
    channels: (row.channels as string[]) ?? [],
    submittedAt: String(row.submitted_at),
    staffNotificationStatus: row.staff_notification_status as NotificationState,
    staffNotificationAttempts: Number(row.staff_notification_attempts ?? 0),
    applicantReceiptStatus: row.applicant_receipt_status as NotificationState,
    applicantReceiptAttempts: Number(row.applicant_receipt_attempts ?? 0),
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

export async function loadApplicationNotification(id: string): Promise<ApplicationNotificationRecord | null> {
  const { data, error } = await partnerProgramStorageClient()
    .from("partner_program_applications")
    .select(NOTIFICATION_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return mapNotificationRecord(data as Record<string, unknown>);
}

export async function deliverStoredApplicationNotifications(id: string, explicit = false): Promise<void> {
  const record = await loadApplicationNotification(id);
  if (!record) return;
  await deliverApplicationChannel(record, "staff", explicit);
  const refreshed = await loadApplicationNotification(id);
  if (!refreshed) return;
  await deliverApplicationChannel(refreshed, "applicant", explicit);
}

export async function deliverPendingApplicationNotifications(limit = 10): Promise<number> {
  const { data, error } = await partnerProgramStorageClient()
    .from("partner_program_applications")
    .select("id")
    .or("staff_notification_status.eq.pending,staff_notification_status.eq.failed,applicant_receipt_status.eq.pending,applicant_receipt_status.eq.failed")
    .order("submitted_at", { ascending: true })
    .limit(limit);
  if (error || !data) return 0;
  for (const row of data) {
    await deliverStoredApplicationNotifications(String(row.id), false);
  }
  return data.length;
}
