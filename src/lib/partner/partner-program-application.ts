import { createHash, randomBytes } from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  PARTNER_APPLICATION_ACTIVITIES,
  PARTNER_APPLICATION_CHANNELS,
} from "@/lib/partner/partner-program-application-options";
import { isRecognizedPartnerLocation, partnerLocationName } from "@/lib/partner/partner-locations";
import { sanitizePartnerInvitationCode } from "@/lib/partner/partner-program";
import { getSupabaseUrl } from "@/lib/supabase/env";

const ACTIVITY_VALUES = new Set<string>(PARTNER_APPLICATION_ACTIVITIES.map((item) => item.value));
const CHANNEL_VALUES = new Set<string>(PARTNER_APPLICATION_CHANNELS.map((item) => item.value));
const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RATE_LIMIT = 5;

export const PARTNER_APPLICATION_STATUSES = ["new", "reviewing", "accepted", "declined", "registered"] as const;
export type PartnerApplicationStatus = (typeof PARTNER_APPLICATION_STATUSES)[number];

export type PartnerProgramApplicationInput = {
  fullName: string;
  email: string;
  countryCode: string;
  channels: string[];
  activities: string[];
  privacyConsent: boolean;
  marketingOptIn: boolean;
  companyWebsite: string;
  startedAt: number;
  idempotencyKey: string;
  sponsorReference: string;
};

export type StoredPartnerApplication = {
  id: string;
  reference: string;
  email: string;
  status: PartnerApplicationStatus;
};

export type PartnerProgramApplicationResult =
  | { ok: true; status: "received" | "duplicate"; application: StoredPartnerApplication }
  | { ok: false; error: string };

export class PartnerProgramStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PartnerProgramStorageError";
  }
}

export type ResolvedSponsor = {
  kind: "username" | "invitation";
  value: string;
  partnerId: string | null;
};

type InsertRow = {
  reference: string;
  idempotency_key: string;
  full_name: string;
  email: string;
  country_code: string;
  country_name: string;
  channels: string[];
  activities: string[];
  privacy_accepted_at: string;
  marketing_opt_in: boolean;
  marketing_consent_at: string | null;
  sponsor_reference: string | null;
  sponsor_kind: ResolvedSponsor["kind"] | null;
  sponsor_partner_id: string | null;
  ip_hash: string | null;
  status: "new";
  submitted_at: string;
};

export type PartnerApplicationStore = {
  findByEmail(email: string): Promise<StoredPartnerApplication | null>;
  findByIdempotencyKey(key: string): Promise<StoredPartnerApplication | null>;
  countRecentByIp(ipHash: string, sinceIso: string): Promise<number>;
  insert(row: InsertRow): Promise<{ ok: true; application: StoredPartnerApplication } | { ok: false; conflict: "email" | "idempotency" | "reference" }>;
  resolveSponsor(reference: string): Promise<ResolvedSponsor | null>;
  recordSubmitted(applicationId: string): Promise<void>;
};

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => asString(item)).filter(Boolean);
  const single = asString(value);
  return single ? [single] : [];
}

export function parsePartnerProgramApplication(body: Record<string, unknown>): PartnerProgramApplicationInput {
  return {
    fullName: asString(body.fullName),
    email: asString(body.email).toLowerCase(),
    countryCode: asString(body.countryCode).toUpperCase(),
    channels: [...new Set(asStringList(body.channels))],
    activities: [...new Set(asStringList(body.activities))],
    privacyConsent: body.privacyConsent === true || body.privacyConsent === "true" || body.privacyConsent === "on",
    marketingOptIn: body.marketingOptIn === true || body.marketingOptIn === "true" || body.marketingOptIn === "on",
    companyWebsite: asString(body.companyWebsite),
    startedAt: Number(body.startedAt),
    idempotencyKey: asString(body.idempotencyKey),
    sponsorReference: asString(body.sponsorReference),
  };
}

export function validatePartnerProgramApplication(
  input: PartnerProgramApplicationInput,
  now = Date.now()
): string | null {
  if (input.companyWebsite) return "We could not accept this application.";
  if (!Number.isFinite(input.startedAt)) return "Please reload the page and submit the application again.";
  const elapsed = now - input.startedAt;
  if (elapsed < 3000 || elapsed > 2 * 60 * 60 * 1000) {
    return "Please reload the page and submit the application again.";
  }
  if (input.fullName.length < 2 || input.fullName.length > 120) return "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) || input.email.length > 200) {
    return "Enter a valid email address.";
  }
  if (!isRecognizedPartnerLocation(input.countryCode)) return "Choose a country or territory.";
  if (input.channels.length < 1 || input.channels.some((value) => !CHANNEL_VALUES.has(value))) {
    return "Select at least one channel.";
  }
  if (input.activities.length < 1 || input.activities.some((value) => !ACTIVITY_VALUES.has(value))) {
    return "Select at least one way you would participate.";
  }
  if (!input.privacyConsent) return "Consent to store this application is required.";
  if (input.idempotencyKey && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.idempotencyKey)) {
    return "Please reload the page and submit the application again.";
  }
  return null;
}

export function createApplicationReference(bytes: Buffer = randomBytes(8)): string {
  let reference = "IPA-";
  for (let index = 0; index < 8; index += 1) {
    reference += REFERENCE_ALPHABET[bytes[index % bytes.length] % REFERENCE_ALPHABET.length];
  }
  return reference;
}

export function normalizeSponsorReference(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const invitation = sanitizePartnerInvitationCode(trimmed);
  if (invitation) return invitation;
  const username = trimmed.toLowerCase();
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(username) && username.length >= 3 && username.length <= 40
    ? username
    : null;
}

/** Uses the rotated secret key only. A legacy service-role JWT is refused. */
export function getPartnerProgramStorageKey(): string {
  const dedicated = process.env.SUPABASE_SECRET_KEY?.trim();
  const fallback = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const key = dedicated || fallback || "";
  if (!key.startsWith("sb_secret_")) {
    throw new PartnerProgramStorageError(
      "Partner applications are not stored with the legacy service-role credential."
    );
  }
  return key;
}

export function partnerProgramStorageClient(): SupabaseClient {
  return createClient(getSupabaseUrl(), getPartnerProgramStorageKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function hashApplicationIp(ip: string): string {
  return createHash("sha256").update(`${getPartnerProgramStorageKey()}:${ip}`).digest("hex");
}

function mapStored(row: { id: string; reference: string; email: string; status: string }): StoredPartnerApplication {
  return {
    id: row.id,
    reference: row.reference,
    email: row.email,
    status: row.status as PartnerApplicationStatus,
  };
}

function supabaseStore(supabase: SupabaseClient): PartnerApplicationStore {
  return {
    async findByEmail(email) {
      const { data, error } = await supabase
        .from("partner_program_applications")
        .select("id, reference, email, status")
        .eq("email", email)
        .maybeSingle();
      if (error) throw new PartnerProgramStorageError(error.message);
      return data ? mapStored(data) : null;
    },
    async findByIdempotencyKey(key) {
      const { data, error } = await supabase
        .from("partner_program_applications")
        .select("id, reference, email, status")
        .eq("idempotency_key", key)
        .maybeSingle();
      if (error) throw new PartnerProgramStorageError(error.message);
      return data ? mapStored(data) : null;
    },
    async countRecentByIp(ipHash, sinceIso) {
      const { count, error } = await supabase
        .from("partner_program_applications")
        .select("id", { count: "exact", head: true })
        .eq("ip_hash", ipHash)
        .gte("submitted_at", sinceIso);
      if (error) throw new PartnerProgramStorageError(error.message);
      return count ?? 0;
    },
    async insert(row) {
      const { data, error } = await supabase
        .from("partner_program_applications")
        .insert(row)
        .select("id, reference, email, status")
        .single();
      if (error?.code === "23505") {
        if (/idempotency/i.test(error.message)) return { ok: false, conflict: "idempotency" };
        if (/reference/i.test(error.message)) return { ok: false, conflict: "reference" };
        return { ok: false, conflict: "email" };
      }
      if (error || !data) throw new PartnerProgramStorageError(error?.message ?? "Insert failed");
      return { ok: true, application: mapStored(data) };
    },
    async resolveSponsor(reference) {
      const invitationCode = sanitizePartnerInvitationCode(reference);
      if (invitationCode) {
        const { data, error } = await supabase
          .from("partner_invitations")
          .select("code, sponsor_partner_id, status")
          .eq("code", invitationCode)
          .maybeSingle();
        if (!error && data && data.status !== "revoked" && data.status !== "expired") {
          return {
            kind: "invitation",
            value: String(data.code),
            partnerId: data.sponsor_partner_id ? String(data.sponsor_partner_id) : null,
          };
        }
      }
      const username = reference.toLowerCase();
      const { data: partner, error: partnerError } = await supabase
        .from("partners")
        .select("id, username")
        .eq("username", username)
        .maybeSingle();
      if (partnerError || !partner?.username) return null;
      return { kind: "username", value: String(partner.username), partnerId: String(partner.id) };
    },
    async recordSubmitted(applicationId) {
      const { error } = await supabase.from("partner_program_application_events").insert({
        application_id: applicationId,
        actor_email: "applicant",
        action: "submitted",
        to_status: "new",
        note: "Application stored. Earning eligibility was not granted.",
      });
      if (error) console.error("[partner-program-application] audit insert failed");
    },
  };
}

export async function submitPartnerProgramApplication(
  input: PartnerProgramApplicationInput,
  ipHash: string | null,
  store: PartnerApplicationStore = supabaseStore(partnerProgramStorageClient())
): Promise<PartnerProgramApplicationResult> {
  const invalid = validatePartnerProgramApplication(input);
  if (invalid) return { ok: false, error: invalid };

  try {
    if (input.idempotencyKey) {
      const existingKey = await store.findByIdempotencyKey(input.idempotencyKey);
      if (existingKey) return { ok: true, status: "duplicate", application: existingKey };
    }
    const existingEmail = await store.findByEmail(input.email);
    if (existingEmail) return { ok: true, status: "duplicate", application: existingEmail };

    if (ipHash) {
      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const count = await store.countRecentByIp(ipHash, since);
      if (count >= RATE_LIMIT) {
        return { ok: false, error: "Too many applications were sent from this network. Try again later." };
      }
    }

    const countryName = partnerLocationName(input.countryCode);
    if (!countryName) return { ok: false, error: "Choose a country or territory." };

    const sponsorKey = normalizeSponsorReference(input.sponsorReference);
    let sponsor: ResolvedSponsor | null = null;
    if (sponsorKey) {
      try {
        sponsor = await store.resolveSponsor(sponsorKey);
      } catch {
        console.error("[partner-program-application] sponsor lookup failed");
        sponsor = null;
      }
    }

    const submittedAt = new Date().toISOString();
    const idempotencyKey = input.idempotencyKey || createHash("sha256").update(`${input.email}:${submittedAt}`).digest("hex");

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const inserted = await store.insert({
        reference: createApplicationReference(),
        idempotency_key: idempotencyKey,
        full_name: input.fullName,
        email: input.email,
        country_code: input.countryCode,
        country_name: countryName,
        channels: input.channels,
        activities: input.activities,
        privacy_accepted_at: submittedAt,
        marketing_opt_in: input.marketingOptIn,
        marketing_consent_at: input.marketingOptIn ? submittedAt : null,
        sponsor_reference: sponsor?.value ?? null,
        sponsor_kind: sponsor?.kind ?? null,
        sponsor_partner_id: sponsor?.partnerId ?? null,
        ip_hash: ipHash,
        status: "new",
        submitted_at: submittedAt,
      });
      if (inserted.ok) {
        await store.recordSubmitted(inserted.application.id);
        return { ok: true, status: "received", application: inserted.application };
      }
      if (inserted.conflict === "reference") continue;
      const existing =
        inserted.conflict === "idempotency" && input.idempotencyKey
          ? await store.findByIdempotencyKey(input.idempotencyKey)
          : await store.findByEmail(input.email);
      if (existing) return { ok: true, status: "duplicate", application: existing };
      return storageFailure("duplicate application could not be loaded");
    }
    return storageFailure("reference collision");
  } catch (error) {
    if (error instanceof PartnerProgramStorageError) {
      if (/does not exist|schema cache|legacy service-role/i.test(error.message)) {
        console.error("[partner-program-application] storage unavailable");
      }
      return storageFailure(error.message);
    }
    console.error("[partner-program-application] submit failed");
    return storageFailure("unexpected");
  }
}

function storageFailure(message: string): PartnerProgramApplicationResult {
  if (!/does not exist|schema cache|legacy service-role/i.test(message)) {
    console.error("[partner-program-application] storage failed");
  }
  return {
    ok: false,
    error: "We could not save your application. Please try again later.",
  };
}
