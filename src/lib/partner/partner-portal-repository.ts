import { normalizeEmail } from "@/lib/auth/normalize-email";
import { writeAuditEvent } from "@/lib/partner/partner-audit";
import { getPartnerOpportunityOwnershipDays } from "@/lib/partner/partner-config";
import { PartnerError } from "@/lib/partner/partner-repository";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Repository helpers for the partner-facing portal: travel introductions, hospitality
 * opportunities, support tickets, resources, announcements, and attribution summaries.
 * All access goes through the service-role client; callers must scope by partner id.
 */

function dbError(context: string, error: { message: string }): never {
  throw new PartnerError("database_error", `${context}: ${error.message}`);
}

function clean(value: string | null | undefined, max = 2000): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

// ---------------------------------------------------------------------------
// Travel introductions
// ---------------------------------------------------------------------------

export type TravelIntroductionStatus =
  | "submitted"
  | "contacted"
  | "quoted"
  | "confirmed"
  | "travelled"
  | "cancelled"
  | "commission_received"
  | "closed";

export type TravelIntroduction = {
  id: string;
  partnerId: string;
  linkId: string | null;
  travelerName: string;
  travelerEmail: string;
  travelerPhone: string | null;
  destination: string | null;
  travelDates: string | null;
  flexibility: string | null;
  partySize: string | null;
  budgetRange: string | null;
  preferences: string | null;
  followUpPermission: boolean;
  status: TravelIntroductionStatus;
  createdAt: string;
  updatedAt: string;
};

function mapTravelRow(row: Record<string, unknown>): TravelIntroduction {
  return {
    id: row.id as string,
    partnerId: row.partner_id as string,
    linkId: (row.link_id as string | null) ?? null,
    travelerName: row.traveler_name as string,
    travelerEmail: row.traveler_email as string,
    travelerPhone: (row.traveler_phone as string | null) ?? null,
    destination: (row.destination as string | null) ?? null,
    travelDates: (row.travel_dates as string | null) ?? null,
    flexibility: (row.flexibility as string | null) ?? null,
    partySize: (row.party_size as string | null) ?? null,
    budgetRange: (row.budget_range as string | null) ?? null,
    preferences: (row.preferences as string | null) ?? null,
    followUpPermission: Boolean(row.follow_up_permission),
    status: row.status as TravelIntroductionStatus,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export type CreateTravelIntroductionInput = {
  partnerId: string;
  linkId?: string | null;
  travelerName: string;
  travelerEmail: string;
  travelerPhone?: string | null;
  destination?: string | null;
  travelDates?: string | null;
  flexibility?: string | null;
  partySize?: string | null;
  budgetRange?: string | null;
  preferences?: string | null;
  followUpPermission: boolean;
};

export async function createTravelIntroduction(
  input: CreateTravelIntroductionInput
): Promise<TravelIntroduction> {
  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from("partner_travel_introductions")
    .insert({
      partner_id: input.partnerId,
      link_id: input.linkId ?? null,
      traveler_name: clean(input.travelerName, 200),
      traveler_email: normalizeEmail(input.travelerEmail),
      traveler_phone: clean(input.travelerPhone, 60),
      destination: clean(input.destination, 300),
      travel_dates: clean(input.travelDates, 300),
      flexibility: clean(input.flexibility, 300),
      party_size: clean(input.partySize, 60),
      budget_range: clean(input.budgetRange, 120),
      preferences: clean(input.preferences, 3000),
      follow_up_permission: input.followUpPermission,
      status_timeline: [{ status: "submitted", at: now }],
    })
    .select("*")
    .single();

  if (error) {
    dbError("Failed to create travel introduction", error);
  }

  const record = mapTravelRow(data as Record<string, unknown>);
  await writeAuditEvent({
    action: "travel_introduction.created",
    entityType: "partner_travel_introduction",
    entityId: record.id,
    metadata: { partnerId: input.partnerId, linkId: input.linkId ?? null },
  });
  return record;
}

export async function listTravelIntroductions(
  partnerId: string,
  options: { limit?: number } = {}
): Promise<TravelIntroduction[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_travel_introductions")
    .select("*")
    .eq("partner_id", partnerId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 100, 1), 500));

  if (error) {
    dbError("Failed to load travel introductions", error);
  }

  return (data ?? []).map((row) => mapTravelRow(row as Record<string, unknown>));
}

// ---------------------------------------------------------------------------
// Hospitality / campaign opportunities
// ---------------------------------------------------------------------------

export type OpportunityStatus =
  | "registered"
  | "duplicate_review"
  | "outreach"
  | "interested"
  | "qualified"
  | "proposal_internal"
  | "proposal_sent"
  | "agreement_signed"
  | "client_paid"
  | "creator_confirmed"
  | "in_delivery"
  | "completed"
  | "commission_settled"
  | "closed_lost";

export type PartnerOpportunity = {
  id: string;
  partnerId: string;
  linkId: string | null;
  companyName: string;
  propertyName: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string | null;
  contactSource: string | null;
  needs: string | null;
  budgetRange: string | null;
  dates: string | null;
  deliverables: string | null;
  creatorSuggestions: string | null;
  ownershipExpiresAt: string | null;
  duplicateOfId: string | null;
  status: OpportunityStatus;
  createdAt: string;
  updatedAt: string;
};

function mapOpportunityRow(row: Record<string, unknown>): PartnerOpportunity {
  return {
    id: row.id as string,
    partnerId: row.partner_id as string,
    linkId: (row.link_id as string | null) ?? null,
    companyName: row.company_name as string,
    propertyName: (row.property_name as string | null) ?? null,
    contactName: row.contact_name as string,
    contactEmail: row.contact_email as string,
    contactPhone: (row.contact_phone as string | null) ?? null,
    contactSource: (row.contact_source as string | null) ?? null,
    needs: (row.needs as string | null) ?? null,
    budgetRange: (row.budget_range as string | null) ?? null,
    dates: (row.dates as string | null) ?? null,
    deliverables: (row.deliverables as string | null) ?? null,
    creatorSuggestions: (row.creator_suggestions as string | null) ?? null,
    ownershipExpiresAt: (row.ownership_expires_at as string | null) ?? null,
    duplicateOfId: (row.duplicate_of_id as string | null) ?? null,
    status: row.status as OpportunityStatus,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export type OpportunityDuplicateMatch = {
  id: string;
  partnerId: string;
  status: OpportunityStatus;
  ownershipExpiresAt: string | null;
  createdAt: string;
  matchedOn: "company" | "contact_email";
};

/**
 * Finds active opportunities (any partner) that match the company name or contact email.
 * For staff/server use only; never return these rows to a partner because they may belong
 * to someone else.
 */
export async function findOpportunityDuplicates(params: {
  companyName: string;
  contactEmail?: string | null;
  excludeOpportunityId?: string | null;
}): Promise<OpportunityDuplicateMatch[]> {
  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  const matches = new Map<string, OpportunityDuplicateMatch>();

  const company = params.companyName.trim();
  const email = params.contactEmail ? normalizeEmail(params.contactEmail) : "";

  const collect = (rows: unknown[] | null, matchedOn: OpportunityDuplicateMatch["matchedOn"]) => {
    for (const raw of rows ?? []) {
      const row = raw as Record<string, unknown>;
      const id = row.id as string;
      if (id === params.excludeOpportunityId || matches.has(id)) continue;
      matches.set(id, {
        id,
        partnerId: row.partner_id as string,
        status: row.status as OpportunityStatus,
        ownershipExpiresAt: (row.ownership_expires_at as string | null) ?? null,
        createdAt: row.created_at as string,
        matchedOn,
      });
    }
  };

  if (company) {
    const { data, error } = await supabase
      .from("partner_opportunities")
      .select("id, partner_id, status, ownership_expires_at, created_at")
      .ilike("company_name", escapeLike(company))
      .neq("status", "closed_lost")
      .or(`ownership_expires_at.is.null,ownership_expires_at.gt.${nowIso}`)
      .limit(25);
    if (error) dbError("Failed to check opportunity duplicates", error);
    collect(data, "company");
  }

  if (email) {
    const { data, error } = await supabase
      .from("partner_opportunities")
      .select("id, partner_id, status, ownership_expires_at, created_at")
      .eq("contact_email", email)
      .neq("status", "closed_lost")
      .or(`ownership_expires_at.is.null,ownership_expires_at.gt.${nowIso}`)
      .limit(25);
    if (error) dbError("Failed to check opportunity duplicates", error);
    collect(data, "contact_email");
  }

  return [...matches.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export type CreateOpportunityInput = {
  partnerId: string;
  linkId?: string | null;
  companyName: string;
  propertyName?: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone?: string | null;
  contactSource?: string | null;
  needs?: string | null;
  budgetRange?: string | null;
  dates?: string | null;
  deliverables?: string | null;
  creatorSuggestions?: string | null;
};

export type CreateOpportunityResult = {
  opportunity: PartnerOpportunity;
  /** True when another active opportunity matches; the new record is flagged for staff review. */
  duplicateReview: boolean;
};

/**
 * Registers an opportunity. A matching active registration (by any partner) does not block
 * the submission; it is routed to `duplicate_review` so staff decide ownership.
 */
export async function createOpportunity(
  input: CreateOpportunityInput
): Promise<CreateOpportunityResult> {
  const contactEmail = normalizeEmail(input.contactEmail);
  const duplicates = await findOpportunityDuplicates({
    companyName: input.companyName,
    contactEmail,
  });
  const original = duplicates[0] ?? null;
  const nowIso = new Date().toISOString();
  const ownershipExpiresAt = new Date(
    Date.now() + getPartnerOpportunityOwnershipDays() * 86_400_000
  ).toISOString();

  const { data, error } = await getSupabaseAdmin()
    .from("partner_opportunities")
    .insert({
      partner_id: input.partnerId,
      link_id: input.linkId ?? null,
      company_name: clean(input.companyName, 200),
      property_name: clean(input.propertyName, 200),
      contact_name: clean(input.contactName, 200),
      contact_email: contactEmail,
      contact_phone: clean(input.contactPhone, 60),
      contact_source: clean(input.contactSource, 300),
      needs: clean(input.needs, 3000),
      budget_range: clean(input.budgetRange, 120),
      dates: clean(input.dates, 300),
      deliverables: clean(input.deliverables, 3000),
      creator_suggestions: clean(input.creatorSuggestions, 3000),
      ownership_expires_at: ownershipExpiresAt,
      duplicate_of_id: original?.id ?? null,
      status: original ? "duplicate_review" : "registered",
      status_timeline: [{ status: original ? "duplicate_review" : "registered", at: nowIso }],
    })
    .select("*")
    .single();

  if (error) {
    dbError("Failed to create opportunity", error);
  }

  const opportunity = mapOpportunityRow(data as Record<string, unknown>);
  await writeAuditEvent({
    action: "opportunity.created",
    entityType: "partner_opportunity",
    entityId: opportunity.id,
    metadata: {
      partnerId: input.partnerId,
      duplicateOfId: original?.id ?? null,
      duplicateMatches: duplicates.length,
    },
  });

  return { opportunity, duplicateReview: Boolean(original) };
}

export async function listOpportunities(
  partnerId: string,
  options: { limit?: number } = {}
): Promise<PartnerOpportunity[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_opportunities")
    .select("*")
    .eq("partner_id", partnerId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 100, 1), 500));

  if (error) {
    dbError("Failed to load opportunities", error);
  }

  return (data ?? []).map((row) => mapOpportunityRow(row as Record<string, unknown>));
}

// ---------------------------------------------------------------------------
// Support tickets
// ---------------------------------------------------------------------------

export const SUPPORT_TICKET_CATEGORIES = [
  "general",
  "commission_dispute",
  "payout",
  "attribution",
  "compliance",
  "technical",
] as const;

export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number];

export type SupportTicket = {
  id: string;
  partnerId: string;
  category: SupportTicketCategory;
  subject: string;
  body: string;
  status: "open" | "pending" | "resolved" | "closed";
  createdAt: string;
  updatedAt: string;
};

function mapTicketRow(row: Record<string, unknown>): SupportTicket {
  return {
    id: row.id as string,
    partnerId: row.partner_id as string,
    category: row.category as SupportTicketCategory,
    subject: row.subject as string,
    body: row.body as string,
    status: row.status as SupportTicket["status"],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export async function createSupportTicket(input: {
  partnerId: string;
  category: SupportTicketCategory;
  subject: string;
  body: string;
}): Promise<SupportTicket> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_support_tickets")
    .insert({
      partner_id: input.partnerId,
      category: input.category,
      subject: clean(input.subject, 200),
      body: clean(input.body, 5000),
    })
    .select("*")
    .single();

  if (error) {
    dbError("Failed to create support ticket", error);
  }

  const ticket = mapTicketRow(data as Record<string, unknown>);
  await writeAuditEvent({
    action: "support_ticket.created",
    entityType: "partner_support_ticket",
    entityId: ticket.id,
    metadata: { partnerId: input.partnerId, category: input.category },
  });
  return ticket;
}

export async function listSupportTickets(
  partnerId: string,
  options: { limit?: number } = {}
): Promise<SupportTicket[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_support_tickets")
    .select("*")
    .eq("partner_id", partnerId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 50, 1), 200));

  if (error) {
    dbError("Failed to load support tickets", error);
  }

  return (data ?? []).map((row) => mapTicketRow(row as Record<string, unknown>));
}

// ---------------------------------------------------------------------------
// Resources & announcements
// ---------------------------------------------------------------------------

export type PartnerResource = {
  id: string;
  slug: string;
  title: string;
  category: string;
  summary: string;
  bodyMarkdown: string;
  assetUrl: string | null;
  version: string;
};

export async function listPartnerResources(): Promise<PartnerResource[]> {
  const nowIso = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from("partner_resources")
    .select("*")
    .eq("is_active", true)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .order("category", { ascending: true })
    .order("title", { ascending: true });

  if (error) {
    dbError("Failed to load resources", error);
  }

  return (data ?? []).map((raw) => {
    const row = raw as Record<string, unknown>;
    return {
      id: row.id as string,
      slug: row.slug as string,
      title: row.title as string,
      category: row.category as string,
      summary: (row.summary as string) ?? "",
      bodyMarkdown: (row.body_markdown as string) ?? "",
      assetUrl: (row.asset_url as string | null) ?? null,
      version: (row.version as string) ?? "1.0",
    };
  });
}

export type PartnerAnnouncement = {
  id: string;
  title: string;
  body: string;
  publishedAt: string;
};

export async function listPartnerAnnouncements(limit = 5): Promise<PartnerAnnouncement[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_announcements")
    .select("id, title, body, published_at")
    .in("audience", ["partners", "all"])
    .not("published_at", "is", null)
    .lte("published_at", new Date().toISOString())
    .order("published_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 20));

  if (error) {
    dbError("Failed to load announcements", error);
  }

  return (data ?? []).map((raw) => {
    const row = raw as Record<string, unknown>;
    return {
      id: row.id as string,
      title: row.title as string,
      body: row.body as string,
      publishedAt: row.published_at as string,
    };
  });
}

// ---------------------------------------------------------------------------
// Attribution summaries (customer privacy-preserving)
// ---------------------------------------------------------------------------

export type AttributionSummary = {
  id: string;
  offerSlug: string | null;
  status: "active" | "expired" | "superseded" | "invalidated";
  attributedAt: string;
  expiresAt: string;
  hasPurchase: boolean;
  /** Masked, e.g. "j•••@example.com". Full customer email is never returned to partners. */
  customerLabel: string | null;
};

export function maskEmail(email: string | null | undefined): string | null {
  if (!email || !email.includes("@")) return null;
  const [local, domain] = email.split("@");
  if (!local || !domain) return null;
  return `${local.slice(0, 1)}•••@${domain}`;
}

export type AttributionTotals = {
  visitors: number;
  identifiedCustomers: number;
  purchases: number;
};

export async function listAttributionSummaries(
  partnerId: string,
  options: { limit?: number } = {}
): Promise<{ rows: AttributionSummary[]; totals: AttributionTotals }> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_attributions")
    .select("id, offer_slug, status, attributed_at, expires_at, purchase_id, customer_email")
    .eq("partner_id", partnerId)
    .order("attributed_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 200, 1), 1000));

  if (error) {
    dbError("Failed to load attributions", error);
  }

  const all = (data ?? []).map((raw) => {
    const row = raw as Record<string, unknown>;
    return {
      id: row.id as string,
      offerSlug: (row.offer_slug as string | null) ?? null,
      status: row.status as AttributionSummary["status"],
      attributedAt: row.attributed_at as string,
      expiresAt: row.expires_at as string,
      hasPurchase: Boolean(row.purchase_id),
      customerLabel: maskEmail(row.customer_email as string | null),
    } satisfies AttributionSummary;
  });

  return {
    rows: all.filter((row) => row.hasPurchase || row.customerLabel),
    totals: {
      visitors: all.length,
      identifiedCustomers: all.filter((row) => row.customerLabel).length,
      purchases: all.filter((row) => row.hasPurchase).length,
    },
  };
}

// ---------------------------------------------------------------------------
// Payout items (read-only view for partners)
// ---------------------------------------------------------------------------

export type PartnerPayoutItem = {
  id: string;
  amountCents: number;
  currency: string;
  status: "pending" | "initiated" | "paid" | "failed" | "cancelled";
  createdAt: string;
};

export async function listPartnerPayoutItems(
  partnerId: string,
  options: { limit?: number } = {}
): Promise<PartnerPayoutItem[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_payout_items")
    .select("id, amount_cents, currency, status, created_at")
    .eq("partner_id", partnerId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 50, 1), 200));

  if (error) {
    dbError("Failed to load payout items", error);
  }

  return (data ?? []).map((raw) => {
    const row = raw as Record<string, unknown>;
    return {
      id: row.id as string,
      amountCents: row.amount_cents as number,
      currency: row.currency as string,
      status: row.status as PartnerPayoutItem["status"],
      createdAt: row.created_at as string,
    };
  });
}
