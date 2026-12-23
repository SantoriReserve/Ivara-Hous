import { createHash, randomBytes } from "crypto";
import { ROUTES } from "@/lib/constants";
import { escapeHtml } from "@/lib/email/escape-html";
import { isEmailConfigured, getOwnerNotificationEmail } from "@/lib/email/env";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { renderBrandedEmail } from "@/lib/email/templates";
import { partnerLocationName } from "@/lib/partner/partner-locations";
import {
  partnerApplicationActivityLabel,
  partnerApplicationChannelLabel,
} from "@/lib/partner/partner-program-application-options";
import {
  PartnerProgramStorageError,
  partnerProgramStorageClient,
} from "@/lib/partner/partner-program-application";
import type { PartnerRecord } from "@/lib/partner/partner-types";
import { getSiteUrl } from "@/lib/stripe";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function createRegistrationReference(): string {
  const bytes = randomBytes(8);
  let out = "IPR-";
  for (let i = 0; i < 8; i += 1) {
    out += REFERENCE_ALPHABET[bytes[i]! % REFERENCE_ALPHABET.length];
  }
  return out;
}

export type PartnerRegistrationInput = {
  partner: PartnerRecord;
  fullName: string;
  email: string;
  countryCode: string | null;
  activities: string[];
  channels: string[];
  privacyAccepted: boolean;
  marketingOptIn: boolean;
  sponsorReference: string | null;
  sponsorKind: "invitation" | "username" | null;
  sponsorPartnerId: string | null;
  ipHash: string | null;
};

export async function recordPartnerRegistration(
  input: PartnerRegistrationInput
): Promise<{ id: string; reference: string }> {
  const supabase = partnerProgramStorageClient();
  const submittedAt = new Date().toISOString();
  const countryName = input.countryCode ? partnerLocationName(input.countryCode) : "Not provided";
  const idempotencyKey = createHash("sha256")
    .update(`registration:${input.partner.id}`)
    .digest("hex");

  const existing = await supabase
    .from("partner_program_applications")
    .select("id, reference")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing.data) {
    return { id: String(existing.data.id), reference: String(existing.data.reference) };
  }

  const baseRow = {
    full_name: input.fullName,
    email: input.email.toLowerCase(),
    country_code: input.countryCode,
    country_name: countryName ?? "Not provided",
    channels: input.channels,
    activities: input.activities,
    privacy_accepted_at: input.privacyAccepted ? submittedAt : null,
    marketing_opt_in: input.marketingOptIn,
    marketing_consent_at: input.marketingOptIn ? submittedAt : null,
    sponsor_reference: input.sponsorReference,
    sponsor_kind: input.sponsorKind,
    sponsor_partner_id: input.sponsorPartnerId,
    ip_hash: input.ipHash,
    submitted_at: submittedAt,
    staff_notification_status: "pending",
    applicant_receipt_status: "sent",
    applicant_receipt_sent_at: submittedAt,
    applicant_receipt_error: null,
    internal_notes: "New partner registration. No manual acceptance email is required.",
  };

  // Prefer migration 017 columns; fall back so registration still works before DDL is applied.
  const insertPayloads: Record<string, unknown>[] = [
    {
      ...baseRow,
      entry_kind: "registration",
      partner_id: input.partner.id,
      status: "registered",
    },
    {
      ...baseRow,
      partner_id: input.partner.id,
      status: "registered",
    },
    {
      ...baseRow,
      status: "new",
    },
  ];

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const reference = createRegistrationReference();
    let data: { id: string; reference: string } | null = null;
    let lastError: { code?: string; message?: string } | null = null;

    for (const payload of insertPayloads) {
      const { data: inserted, error } = await supabase
        .from("partner_program_applications")
        .insert({
          reference,
          idempotency_key: idempotencyKey,
          ...payload,
        })
        .select("id, reference")
        .single();

      if (!error && inserted) {
        data = { id: String(inserted.id), reference: String(inserted.reference) };
        lastError = null;
        break;
      }

      lastError = error;
      const message = error?.message ?? "";
      const missingColumn =
        error?.code === "42703" ||
        error?.code === "PGRST204" ||
        /column .* does not exist/i.test(message) ||
        /Could not find the '.*' column/i.test(message);
      const badStatus =
        error?.code === "23514" ||
        /status_check/i.test(message) ||
        (/check constraint/i.test(message) && /status/i.test(message));
      if (missingColumn || badStatus) continue;
      break;
    }

    if (data) {
      await supabase.from("partner_program_application_events").insert({
        application_id: data.id,
        actor_email: "system:registration",
        action: "registered",
        from_status: null,
        to_status: "registered",
        note: "Self-service partner registration. No manual acceptance is required.",
      });
      return { id: data.id, reference: data.reference };
    }

    if (lastError?.code === "23505" && /reference/i.test(lastError.message ?? "")) continue;
    if (lastError?.code === "23505") {
      const raced = await supabase
        .from("partner_program_applications")
        .select("id, reference")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (raced.data) {
        return { id: String(raced.data.id), reference: String(raced.data.reference) };
      }
    }
    throw new PartnerProgramStorageError(lastError?.message ?? "Could not store registration.");
  }

  throw new PartnerProgramStorageError("Could not allocate a registration reference.");
}

export async function notifyOwnerOfPartnerRegistration(params: {
  registrationId: string;
  reference: string;
  fullName: string;
  email: string;
  countryName: string;
  activities: string[];
  submittedAt: string;
}): Promise<void> {
  if (!isEmailConfigured() || !process.env.EMAIL_FROM?.trim()) return;
  const owner = getOwnerNotificationEmail();
  if (!owner) return;

  const activityLabels = params.activities.map(partnerApplicationActivityLabel).join(", ") || "Not provided";
  const adminUrl = `${getSiteUrl()}${ROUTES.adminPartnerProgramApplications}/${params.registrationId}`;
  const html = renderBrandedEmail({
    eyebrow: "New partner registration",
    preheader: `${params.fullName} joined Ivara Partners`,
    headline: "New partner registration",
    bodyHtml: `
      <p style="margin:0 0 16px;">A partner created an account through self-service registration.</p>
      <p style="margin:0 0 8px;"><strong>Name:</strong> ${escapeHtml(params.fullName)}</p>
      <p style="margin:0 0 8px;"><strong>Email:</strong> ${escapeHtml(params.email)}</p>
      <p style="margin:0 0 8px;"><strong>Country:</strong> ${escapeHtml(params.countryName)}</p>
      <p style="margin:0 0 8px;"><strong>Activities:</strong> ${escapeHtml(activityLabels)}</p>
      <p style="margin:0 0 8px;"><strong>Submitted:</strong> ${escapeHtml(params.submittedAt)}</p>
      <p style="margin:0 0 8px;"><strong>Reference:</strong> ${escapeHtml(params.reference)}</p>
      <p style="margin:16px 0 0;">No manual acceptance email is required for ordinary registrations.</p>
    `,
    ctaLabel: "Open registration",
    ctaUrl: adminUrl,
    footerNote: "Internal owner alert for a new partner registration.",
  });

  const sent = await sendBrandedEmail({
    to: owner,
    subject: `New partner registration ${params.reference}`,
    html,
    emailType: "partner_program_registration_staff",
    replyTo: params.email,
  });

  const supabase = partnerProgramStorageClient();
  await supabase
    .from("partner_program_applications")
    .update({
      staff_notification_status: sent.sent && sent.resendId ? "sent" : "failed",
      staff_notification_attempts: 1,
      staff_notification_provider_id: sent.sent ? sent.resendId : null,
      staff_notification_sent_at: sent.sent && sent.resendId ? new Date().toISOString() : null,
      staff_notification_error: sent.sent && sent.resendId ? null : sent.sent ? "Missing provider id" : ("reason" in sent ? sent.reason : "send failed"),
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.registrationId);
}

export async function sendPartnerWelcomeEmail(params: {
  partnerId: string;
  email: string;
  fullName: string;
}): Promise<{ sent: boolean; reason?: string }> {
  if (!isEmailConfigured() || !process.env.EMAIL_FROM?.trim()) {
    return { sent: false, reason: "email_not_configured" };
  }

  const admin = getSupabaseAdmin();
  const { data: row } = await admin
    .from("partners")
    .select("id, onboarding_state")
    .eq("id", params.partnerId)
    .maybeSingle();
  if (!row) return { sent: false, reason: "partner_not_found" };

  const state = (row.onboarding_state as Record<string, unknown> | null) ?? {};
  if (state.welcomeEmailSentAt) {
    return { sent: false, reason: "already_sent" };
  }

  const dashboardUrl = `${getSiteUrl()}${ROUTES.partnersDashboard}`;
  const html = renderBrandedEmail({
    eyebrow: "Ivara Partners",
    preheader: "Your account is ready. Continue to your dashboard.",
    headline: "Welcome to Ivara Partners",
    bodyHtml: `
      <p style="margin:0 0 16px;">Welcome to Ivara Partners.</p>
      <p style="margin:0 0 16px;">Your account is ready. Sign in to choose your username, complete onboarding, and explore your partner tools.</p>
      <p style="margin:0 0 16px;">Your dashboard shows the steps required to activate eligible earning activities and set up payouts.</p>
      <p style="margin:0;">Ivara Hous</p>
    `,
    ctaLabel: "Continue to your dashboard",
    ctaUrl: dashboardUrl,
  });

  const sent = await sendBrandedEmail({
    to: params.email,
    subject: "Welcome to Ivara Partners",
    html,
    emailType: "partner_welcome",
  });

  if (sent.sent && sent.resendId) {
    await admin
      .from("partners")
      .update({
        onboarding_state: {
          ...state,
          welcomeEmailSentAt: new Date().toISOString(),
          welcomeEmailProviderId: sent.resendId,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.partnerId);
    return { sent: true };
  }

  return { sent: false, reason: sent.sent ? "missing_provider_id" : ("reason" in sent ? sent.reason : "send_failed") };
}

export function registrationChannelLabels(channels: string[]): string {
  return channels.map(partnerApplicationChannelLabel).join(", ");
}
