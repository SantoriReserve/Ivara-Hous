import { isAutomatedTestEmail } from "@/lib/admin/admin-test-data";
import { getPartnerMinPayoutCents } from "@/lib/partner/partner-config";
import { PartnerError } from "@/lib/partner/partner-repository";
import { maskEmail } from "@/lib/partner/partner-portal-repository";
import type { CommissionStatus, PartnerAccountStatus } from "@/lib/partner/partner-types";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Staff-only read/write helpers for the admin Partner Platform section.
 * Uses the service-role client; every caller (server action / page) must authorize first.
 * Mutations here do NOT write audit events; the server actions do, with the staff actor.
 */

type Row = Record<string, unknown>;

function dbError(context: string, error: { message: string }): never {
  throw new PartnerError("database_error", `${context}: ${error.message}`);
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNum(value: unknown): number | null {
  return value === null || value === undefined ? null : num(value);
}

/**
 * Runs a loader and returns null on failure so one broken query (e.g. migration not applied yet)
 * degrades a single panel instead of crashing the whole admin page.
 */
export async function loadOrNull<T>(label: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    console.error(`[partner-admin] ${label} failed:`, error);
    return null;
  }
}

const PAGE_SIZE = 1000;
const MAX_ROWS = 20_000;

/** Pages through a Supabase select so metric totals aren't silently capped at 1000 rows. */
async function fetchAllRows(
  build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  context: string
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const { data, error } = await build(from, from + PAGE_SIZE - 1);
    if (error) dbError(context, error);
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

function chunk<T>(items: readonly T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// ---------------------------------------------------------------------------
// Partner labels (id -> display info)
// ---------------------------------------------------------------------------

export type PartnerLabel = { id: string; name: string; email: string; referralCode: string };

export async function getPartnerLabels(partnerIds: readonly string[]): Promise<Map<string, PartnerLabel>> {
  const labels = new Map<string, PartnerLabel>();
  const unique = [...new Set(partnerIds.filter(Boolean))];
  for (const ids of chunk(unique)) {
    const { data, error } = await getSupabaseAdmin()
      .from("partners")
      .select("id, full_name, email, referral_code")
      .in("id", ids);
    if (error) dbError("Failed to load partner labels", error);
    for (const raw of data ?? []) {
      const row = raw as Row;
      labels.set(row.id as string, {
        id: row.id as string,
        name: str(row.full_name) || "Partner",
        email: str(row.email) ?? "",
        referralCode: str(row.referral_code) ?? "",
      });
    }
  }
  return labels;
}

// ---------------------------------------------------------------------------
// Founder metrics: genuine revenue vs commissions. Network size is NOT the headline.
// ---------------------------------------------------------------------------

export type PartnerFounderMetrics = {
  currency: string;
  /** Collected revenue from completed purchases attributed to a (non-test) partner. */
  attributedRevenueCents: number;
  attributedPurchaseCount: number;
  /** All completed purchase revenue, to show how much of revenue is partner-driven. */
  totalRevenueCents: number;
  /** Commission obligations still live (not reversed): pending+approved+payable+in-flight+paid+held. */
  commissionsLiveCents: number;
  commissionsPendingCents: number;
  commissionsPayableCents: number;
  commissionsPaidCents: number;
  commissionsHeldCents: number;
  commissionsReversedCents: number;
  retainedAfterCommissionsCents: number;
  /** commissionsLive / attributedRevenue, as a percentage; null when no attributed revenue. */
  commissionCostPct: number | null;
  travelIntroCount: number;
  travelReceivedCommissionCents: number;
  campaignAgencyFeeCents: number;
  campaignPartnerCommissionCents: number;
  /** Secondary context only. */
  network: {
    totalPartners: number;
    salesEligible: number;
    dormant: number;
    restricted: number;
    activeLast30Days: number;
    partnersWithSales: number;
  };
};

const CAMPAIGN_REVENUE_STATUSES = new Set([
  "client_paid",
  "creator_confirmed",
  "in_delivery",
  "completed",
  "commission_settled",
]);

export async function getPartnerFounderMetrics(
  options: { includeTestData?: boolean } = {}
): Promise<PartnerFounderMetrics> {
  const includeTest = options.includeTestData ?? false;
  const supabase = getSupabaseAdmin();

  const [partnerRows, purchaseRows, allocationRows, travelRows, oppRows] = await Promise.all([
    fetchAllRows(
      (from, to) =>
        supabase
          .from("partners")
          .select("id, account_status, sales_eligible, is_test_account, last_meaningful_activity_at")
          .range(from, to),
      "Failed to load partners"
    ),
    fetchAllRows(
      (from, to) =>
        supabase
          .from("purchases")
          .select("id, amount_cents, currency, customer_email, attributed_partner_id")
          .eq("status", "completed")
          .range(from, to),
      "Failed to load purchases"
    ),
    fetchAllRows(
      (from, to) =>
        supabase
          .from("partner_commission_allocations")
          .select("partner_id, status, amount_cents, metadata")
          .range(from, to),
      "Failed to load commission allocations"
    ),
    fetchAllRows(
      (from, to) =>
        supabase
          .from("partner_travel_introductions")
          .select("partner_id, received_commission_cents")
          .range(from, to),
      "Failed to load travel introductions"
    ),
    fetchAllRows(
      (from, to) =>
        supabase
          .from("partner_opportunities")
          .select("partner_id, status, agency_fee_cents, partner_commission_cents")
          .range(from, to),
      "Failed to load opportunities"
    ),
  ]);

  const testPartnerIds = new Set(
    partnerRows.filter((row) => row.is_test_account === true).map((row) => row.id as string)
  );
  const excluded = (partnerId: unknown) =>
    !includeTest && typeof partnerId === "string" && testPartnerIds.has(partnerId);

  let totalRevenueCents = 0;
  let attributedRevenueCents = 0;
  let attributedPurchaseCount = 0;
  let currency = "usd";
  const partnersWithSales = new Set<string>();

  for (const row of purchaseRows) {
    if (!includeTest && isAutomatedTestEmail(str(row.customer_email))) continue;
    const amount = num(row.amount_cents);
    currency = str(row.currency) ?? currency;
    totalRevenueCents += amount;

    const partnerId = str(row.attributed_partner_id);
    if (partnerId && !excluded(partnerId)) {
      attributedRevenueCents += amount;
      attributedPurchaseCount += 1;
      partnersWithSales.add(partnerId);
    }
  }

  let pending = 0;
  let payable = 0;
  let paid = 0;
  let held = 0;
  let reversed = 0;
  for (const row of allocationRows) {
    if (excluded(row.partner_id)) continue;
    const amount = num(row.amount_cents);
    const status = row.status as CommissionStatus;
    const metadata = (row.metadata ?? {}) as Row;
    reversed += num(metadata.reversedCents);

    if (status === "pending" || status === "approved") pending += amount;
    else if (status === "payable" || status === "payout_initiated") payable += amount;
    else if (status === "paid") paid += amount;
    else if (status === "held" || status === "disputed") held += amount;
  }
  const live = pending + payable + paid + held;

  const travelRowsScoped = travelRows.filter((row) => !excluded(row.partner_id));
  const oppRowsScoped = oppRows.filter((row) => !excluded(row.partner_id));

  const cutoff30 = Date.now() - 30 * 86_400_000;
  const scopedPartners = partnerRows.filter((row) => includeTest || row.is_test_account !== true);

  return {
    currency,
    attributedRevenueCents,
    attributedPurchaseCount,
    totalRevenueCents,
    commissionsLiveCents: live,
    commissionsPendingCents: pending,
    commissionsPayableCents: payable,
    commissionsPaidCents: paid,
    commissionsHeldCents: held,
    commissionsReversedCents: reversed,
    retainedAfterCommissionsCents: attributedRevenueCents - live,
    commissionCostPct: attributedRevenueCents > 0 ? (live / attributedRevenueCents) * 100 : null,
    travelIntroCount: travelRowsScoped.length,
    travelReceivedCommissionCents: travelRowsScoped.reduce(
      (sum, row) => sum + num(row.received_commission_cents),
      0
    ),
    campaignAgencyFeeCents: oppRowsScoped
      .filter((row) => CAMPAIGN_REVENUE_STATUSES.has(row.status as string))
      .reduce((sum, row) => sum + num(row.agency_fee_cents), 0),
    campaignPartnerCommissionCents: oppRowsScoped
      .filter((row) => CAMPAIGN_REVENUE_STATUSES.has(row.status as string))
      .reduce((sum, row) => sum + num(row.partner_commission_cents), 0),
    network: {
      totalPartners: scopedPartners.length,
      salesEligible: scopedPartners.filter((row) => row.sales_eligible === true).length,
      dormant: scopedPartners.filter((row) => row.account_status === "dormant").length,
      restricted: scopedPartners.filter(
        (row) => row.account_status === "restricted" || row.account_status === "closed"
      ).length,
      activeLast30Days: scopedPartners.filter((row) => {
        const at = Date.parse(str(row.last_meaningful_activity_at) ?? "");
        return Number.isFinite(at) && at >= cutoff30;
      }).length,
      partnersWithSales: [...partnersWithSales].filter((id) => !testPartnerIds.has(id) || includeTest)
        .length,
    },
  };
}

// ---------------------------------------------------------------------------
// Per-partner activity summary (for the partners table)
// ---------------------------------------------------------------------------

export type PartnerActivitySummary = {
  salesCount: number;
  revenueCents: number;
  commissionPendingCents: number;
  commissionPayableCents: number;
  commissionPaidCents: number;
  openTravelIntros: number;
  openOpportunities: number;
};

function emptyActivity(): PartnerActivitySummary {
  return {
    salesCount: 0,
    revenueCents: 0,
    commissionPendingCents: 0,
    commissionPayableCents: 0,
    commissionPaidCents: 0,
    openTravelIntros: 0,
    openOpportunities: 0,
  };
}

export async function getPartnerActivitySummaries(
  partnerIds: readonly string[]
): Promise<Map<string, PartnerActivitySummary>> {
  const result = new Map<string, PartnerActivitySummary>();
  for (const id of partnerIds) result.set(id, emptyActivity());
  const supabase = getSupabaseAdmin();

  for (const ids of chunk(partnerIds, 50)) {
    const [purchases, allocations, travel, opps] = await Promise.all([
      supabase
        .from("purchases")
        .select("attributed_partner_id, amount_cents")
        .eq("status", "completed")
        .in("attributed_partner_id", ids)
        .limit(5000),
      supabase
        .from("partner_commission_allocations")
        .select("partner_id, status, amount_cents")
        .in("partner_id", ids)
        .limit(5000),
      supabase
        .from("partner_travel_introductions")
        .select("partner_id, status")
        .in("partner_id", ids)
        .not("status", "in", "(closed,cancelled,commission_received)")
        .limit(5000),
      supabase
        .from("partner_opportunities")
        .select("partner_id, status")
        .in("partner_id", ids)
        .not("status", "in", "(closed_lost,commission_settled,completed)")
        .limit(5000),
    ]);

    for (const result_ of [purchases, allocations, travel, opps]) {
      if (result_.error) dbError("Failed to load partner activity", result_.error);
    }

    for (const raw of purchases.data ?? []) {
      const row = raw as Row;
      const summary = result.get(row.attributed_partner_id as string);
      if (!summary) continue;
      summary.salesCount += 1;
      summary.revenueCents += num(row.amount_cents);
    }
    for (const raw of allocations.data ?? []) {
      const row = raw as Row;
      const summary = result.get(row.partner_id as string);
      if (!summary) continue;
      const amount = num(row.amount_cents);
      const status = row.status as CommissionStatus;
      if (status === "pending" || status === "approved") summary.commissionPendingCents += amount;
      else if (status === "payable" || status === "payout_initiated") {
        summary.commissionPayableCents += amount;
      } else if (status === "paid") summary.commissionPaidCents += amount;
    }
    for (const raw of travel.data ?? []) {
      const summary = result.get((raw as Row).partner_id as string);
      if (summary) summary.openTravelIntros += 1;
    }
    for (const raw of opps.data ?? []) {
      const summary = result.get((raw as Row).partner_id as string);
      if (summary) summary.openOpportunities += 1;
    }
  }

  return result;
}

export async function getPartnerStatusCounts(): Promise<Record<PartnerAccountStatus, number>> {
  const counts: Record<PartnerAccountStatus, number> = {
    registered: 0,
    onboarding: 0,
    qualified: 0,
    payout_ready: 0,
    dormant: 0,
    restricted: 0,
    closed: 0,
  };
  const rows = await fetchAllRows(
    (from, to) => getSupabaseAdmin().from("partners").select("account_status").range(from, to),
    "Failed to count partners"
  );
  for (const row of rows) {
    const status = row.account_status as PartnerAccountStatus;
    if (status in counts) counts[status] += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

export type AdminInvitation = {
  id: string;
  code: string;
  email: string | null;
  status: "pending" | "accepted" | "revoked" | "expired";
  /** Pending invitations past expiry are shown as expired even if the row says pending. */
  effectiveStatus: "pending" | "accepted" | "revoked" | "expired";
  note: string | null;
  sponsorPartnerId: string | null;
  sponsorName: string | null;
  expiresAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
};

export async function listAdminInvitations(
  options: { status?: string; limit?: number } = {}
): Promise<AdminInvitation[]> {
  let query = getSupabaseAdmin()
    .from("partner_invitations")
    .select("id, code, email, status, note, sponsor_partner_id, expires_at, accepted_at, created_at")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 200, 1), 500));

  if (options.status && ["pending", "accepted", "revoked", "expired"].includes(options.status)) {
    query = query.eq("status", options.status);
  }

  const { data, error } = await query;
  if (error) dbError("Failed to load invitations", error);

  const rows = (data ?? []) as Row[];
  const sponsors = await getPartnerLabels(
    rows.map((row) => str(row.sponsor_partner_id)).filter((id): id is string => Boolean(id))
  );
  const now = Date.now();

  return rows.map((row) => {
    const status = row.status as AdminInvitation["status"];
    const expiresAt = str(row.expires_at);
    const effectiveStatus =
      status === "pending" && expiresAt && Date.parse(expiresAt) <= now ? "expired" : status;
    const sponsorId = str(row.sponsor_partner_id);
    return {
      id: row.id as string,
      code: row.code as string,
      email: str(row.email),
      status,
      effectiveStatus,
      note: str(row.note),
      sponsorPartnerId: sponsorId,
      sponsorName: sponsorId ? (sponsors.get(sponsorId)?.name ?? null) : null,
      expiresAt,
      acceptedAt: str(row.accepted_at),
      createdAt: row.created_at as string,
    };
  });
}

/** Only pending invitations can be revoked; accepted ones are history. Idempotent. */
export async function revokeInvitation(
  invitationId: string
): Promise<{ revoked: boolean; previousStatus: string | null }> {
  const supabase = getSupabaseAdmin();
  const { data: existing, error: loadError } = await supabase
    .from("partner_invitations")
    .select("id, status")
    .eq("id", invitationId)
    .maybeSingle();
  if (loadError) dbError("Failed to load invitation", loadError);
  if (!existing) throw new PartnerError("invitation_invalid", "Invitation not found");

  const previousStatus = existing.status as string;
  if (previousStatus !== "pending") {
    return { revoked: false, previousStatus };
  }

  const { data, error } = await supabase
    .from("partner_invitations")
    .update({ status: "revoked", updated_at: new Date().toISOString() })
    .eq("id", invitationId)
    .eq("status", "pending")
    .select("id");
  if (error) dbError("Failed to revoke invitation", error);

  return { revoked: (data ?? []).length > 0, previousStatus };
}

// ---------------------------------------------------------------------------
// Commission allocations
// ---------------------------------------------------------------------------

export type AdminCommissionRow = {
  id: string;
  purchaseId: string;
  partnerId: string;
  partnerName: string;
  partnerAccountStatus: string | null;
  role: string;
  amountCents: number;
  originalAmountCents: number;
  currency: string;
  bps: number;
  baseAmountCents: number;
  status: CommissionStatus;
  holdReason: string | null;
  customerLabel: string | null;
  productSlug: string | null;
  purchaseStatus: string | null;
  approvedAt: string | null;
  createdAt: string;
};

const COMMISSION_STATUSES: readonly CommissionStatus[] = [
  "pending",
  "approved",
  "payable",
  "payout_initiated",
  "paid",
  "held",
  "reversed",
  "disputed",
];

export function isCommissionStatus(value: string | undefined): value is CommissionStatus {
  return Boolean(value && (COMMISSION_STATUSES as readonly string[]).includes(value));
}

export async function listAdminCommissions(
  options: { status?: CommissionStatus; partnerId?: string; limit?: number } = {}
): Promise<AdminCommissionRow[]> {
  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("partner_commission_allocations")
    .select(
      "id, purchase_id, partner_id, role, amount_cents, currency, bps, base_amount_cents, status, hold_reason, approved_at, created_at, metadata"
    )
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 200, 1), 500));

  if (options.status) query = query.eq("status", options.status);
  if (options.partnerId) query = query.eq("partner_id", options.partnerId);

  const { data, error } = await query;
  if (error) dbError("Failed to load commission allocations", error);
  const rows = (data ?? []) as Row[];

  const partnerIds = [...new Set(rows.map((row) => row.partner_id as string))];
  const purchaseIds = [...new Set(rows.map((row) => row.purchase_id as string))];
  const labels = await getPartnerLabels(partnerIds);

  const partnerStatus = new Map<string, string>();
  for (const ids of chunk(partnerIds)) {
    const { data: partners, error: partnerError } = await supabase
      .from("partners")
      .select("id, account_status")
      .in("id", ids);
    if (partnerError) dbError("Failed to load partner status", partnerError);
    for (const raw of partners ?? []) {
      partnerStatus.set((raw as Row).id as string, (raw as Row).account_status as string);
    }
  }

  const purchases = new Map<string, Row>();
  for (const ids of chunk(purchaseIds)) {
    const { data: purchaseRows, error: purchaseError } = await supabase
      .from("purchases")
      .select("id, customer_email, product_slug, status")
      .in("id", ids);
    if (purchaseError) dbError("Failed to load purchases", purchaseError);
    for (const raw of purchaseRows ?? []) purchases.set((raw as Row).id as string, raw as Row);
  }

  return rows.map((row) => {
    const purchase = purchases.get(row.purchase_id as string);
    const metadata = (row.metadata ?? {}) as Row;
    return {
      id: row.id as string,
      purchaseId: row.purchase_id as string,
      partnerId: row.partner_id as string,
      partnerName: labels.get(row.partner_id as string)?.name ?? "Partner",
      partnerAccountStatus: partnerStatus.get(row.partner_id as string) ?? null,
      role: row.role as string,
      amountCents: num(row.amount_cents),
      originalAmountCents: num(metadata.originalAmountCents ?? row.amount_cents),
      currency: (str(row.currency) ?? "usd").toLowerCase(),
      bps: num(row.bps),
      baseAmountCents: num(row.base_amount_cents),
      status: row.status as CommissionStatus,
      holdReason: str(row.hold_reason),
      customerLabel: maskEmail(str(purchase?.customer_email)),
      productSlug: str(purchase?.product_slug),
      purchaseStatus: str(purchase?.status),
      approvedAt: str(row.approved_at),
      createdAt: row.created_at as string,
    };
  });
}

export async function getCommissionStatusTotals(): Promise<
  Record<CommissionStatus, { count: number; cents: number }>
> {
  const totals = Object.fromEntries(
    COMMISSION_STATUSES.map((status) => [status, { count: 0, cents: 0 }])
  ) as Record<CommissionStatus, { count: number; cents: number }>;

  const rows = await fetchAllRows(
    (from, to) =>
      getSupabaseAdmin()
        .from("partner_commission_allocations")
        .select("status, amount_cents")
        .range(from, to),
    "Failed to total commissions"
  );
  for (const row of rows) {
    const bucket = totals[row.status as CommissionStatus];
    if (!bucket) continue;
    bucket.count += 1;
    bucket.cents += num(row.amount_cents);
  }
  return totals;
}

export type CommissionAdminAction = "approve" | "hold" | "release";

export type CommissionActionResult =
  | { ok: true; from: CommissionStatus; to: CommissionStatus; partnerId: string; purchaseId: string }
  | { ok: false; reason: string };

/**
 * Manual commission controls. All transitions are conditional on the current status so
 * concurrent clicks / cron runs cannot double-apply.
 *  - approve: pending|held -> approved (purchase must be completed, partner not restricted/closed)
 *  - hold: pending|approved|payable -> held (reason required, previous status remembered)
 *  - release: held|disputed -> previous status (default pending; the approval job re-checks it)
 * Paid / in-flight / reversed allocations are never touched here.
 */
export async function applyCommissionAdminAction(params: {
  allocationId: string;
  action: CommissionAdminAction;
  reason?: string | null;
}): Promise<CommissionActionResult> {
  const supabase = getSupabaseAdmin();
  const { data: row, error } = await supabase
    .from("partner_commission_allocations")
    .select("id, purchase_id, partner_id, status, metadata")
    .eq("id", params.allocationId)
    .maybeSingle();
  if (error) dbError("Failed to load allocation", error);
  if (!row) return { ok: false, reason: "Commission allocation not found." };

  const from = row.status as CommissionStatus;
  const metadata = { ...((row.metadata ?? {}) as Row) };
  const now = new Date().toISOString();
  const base = { partnerId: row.partner_id as string, purchaseId: row.purchase_id as string };

  if (params.action === "approve") {
    if (from !== "pending" && from !== "held") {
      return { ok: false, reason: `Cannot approve a ${from} commission.` };
    }

    const [{ data: purchase }, { data: partner }] = await Promise.all([
      supabase.from("purchases").select("status").eq("id", row.purchase_id).maybeSingle(),
      supabase.from("partners").select("account_status").eq("id", row.partner_id).maybeSingle(),
    ]);
    if (purchase?.status !== "completed") {
      return { ok: false, reason: "The purchase is not completed (refunded or missing)." };
    }
    if (partner?.account_status === "restricted" || partner?.account_status === "closed") {
      return { ok: false, reason: "The partner is restricted or closed." };
    }

    const { data: updated, error: updateError } = await supabase
      .from("partner_commission_allocations")
      .update({
        status: "approved",
        approved_at: now,
        hold_reason: null,
        updated_at: now,
      })
      .eq("id", params.allocationId)
      .eq("status", from)
      .select("id");
    if (updateError) dbError("Failed to approve commission", updateError);
    if (!(updated ?? []).length) return { ok: false, reason: "Commission changed; refresh and retry." };
    return { ok: true, from, to: "approved", ...base };
  }

  if (params.action === "hold") {
    const reason = params.reason?.trim();
    if (!reason) return { ok: false, reason: "A reason is required to hold a commission." };
    if (from !== "pending" && from !== "approved" && from !== "payable") {
      return { ok: false, reason: `Cannot hold a ${from} commission.` };
    }

    const { data: updated, error: updateError } = await supabase
      .from("partner_commission_allocations")
      .update({
        status: "held",
        hold_reason: reason.slice(0, 500),
        metadata: { ...metadata, statusBeforeHold: from },
        updated_at: now,
      })
      .eq("id", params.allocationId)
      .eq("status", from)
      .select("id");
    if (updateError) dbError("Failed to hold commission", updateError);
    if (!(updated ?? []).length) return { ok: false, reason: "Commission changed; refresh and retry." };
    return { ok: true, from, to: "held", ...base };
  }

  // release
  if (from !== "held" && from !== "disputed") {
    return { ok: false, reason: `Cannot release a ${from} commission.` };
  }
  const remembered = (metadata.statusBeforeHold ?? metadata.statusBeforeDispute) as
    | CommissionStatus
    | undefined;
  const restoreTo: CommissionStatus =
    remembered === "approved" || remembered === "payable" ? remembered : "pending";

  const { data: updated, error: updateError } = await supabase
    .from("partner_commission_allocations")
    .update({
      status: restoreTo,
      hold_reason: null,
      updated_at: now,
    })
    .eq("id", params.allocationId)
    .eq("status", from)
    .select("id");
  if (updateError) dbError("Failed to release commission", updateError);
  if (!(updated ?? []).length) return { ok: false, reason: "Commission changed; refresh and retry." };
  return { ok: true, from, to: restoreTo, ...base };
}

// ---------------------------------------------------------------------------
// Payout batches (draft only; nothing here moves money)
// ---------------------------------------------------------------------------

export type AdminPayoutBatch = {
  id: string;
  status: string;
  provider: string;
  totalCents: number;
  currency: string;
  itemCount: number;
  failureReason: string | null;
  createdAt: string;
  processedAt: string | null;
};

export async function listPayoutBatches(limit = 50): Promise<AdminPayoutBatch[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("partner_payout_batches")
    .select("id, status, provider, total_cents, currency, failure_reason, created_at, processed_at")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 200));
  if (error) dbError("Failed to load payout batches", error);

  const rows = (data ?? []) as Row[];
  const counts = new Map<string, number>();
  for (const ids of chunk(rows.map((row) => row.id as string))) {
    const { data: items, error: itemError } = await supabase
      .from("partner_payout_items")
      .select("batch_id")
      .in("batch_id", ids)
      .limit(5000);
    if (itemError) dbError("Failed to load payout items", itemError);
    for (const item of items ?? []) {
      const batchId = (item as Row).batch_id as string;
      counts.set(batchId, (counts.get(batchId) ?? 0) + 1);
    }
  }

  return rows.map((row) => ({
    id: row.id as string,
    status: row.status as string,
    provider: row.provider as string,
    totalCents: num(row.total_cents),
    currency: (str(row.currency) ?? "usd").toLowerCase(),
    itemCount: counts.get(row.id as string) ?? 0,
    failureReason: str(row.failure_reason),
    createdAt: row.created_at as string,
    processedAt: str(row.processed_at),
  }));
}

export type PayableSummaryRow = {
  partnerId: string;
  partnerName: string;
  payoutVerificationStatus: string;
  payoutEligible: boolean;
  allocationCount: number;
  totalCents: number;
  currency: string;
  meetsMinimum: boolean;
};

type Draftable = {
  partnerId: string;
  allocationIds: string[];
  totalCents: number;
  currency: string;
};

async function loadDraftablePayables(): Promise<{ groups: Draftable[]; skippedLocked: number }> {
  const supabase = getSupabaseAdmin();

  const { data: openBatches, error: batchError } = await supabase
    .from("partner_payout_batches")
    .select("id")
    .in("status", ["draft", "queued", "processing"])
    .limit(500);
  if (batchError) dbError("Failed to load open payout batches", batchError);

  const lockedAllocationIds = new Set<string>();
  for (const ids of chunk((openBatches ?? []).map((row) => (row as Row).id as string))) {
    const { data: items, error: itemError } = await supabase
      .from("partner_payout_items")
      .select("allocation_ids")
      .in("batch_id", ids)
      .limit(5000);
    if (itemError) dbError("Failed to load open payout items", itemError);
    for (const item of items ?? []) {
      for (const id of ((item as Row).allocation_ids as string[] | null) ?? []) {
        lockedAllocationIds.add(id);
      }
    }
  }

  const rows = await fetchAllRows(
    (from, to) =>
      supabase
        .from("partner_commission_allocations")
        .select("id, partner_id, amount_cents, currency")
        .eq("status", "payable")
        .gt("amount_cents", 0)
        .range(from, to),
    "Failed to load payable commissions"
  );

  const grouped = new Map<string, Draftable>();
  let skippedLocked = 0;
  for (const row of rows) {
    const id = row.id as string;
    if (lockedAllocationIds.has(id)) {
      skippedLocked += 1;
      continue;
    }
    const currency = (str(row.currency) ?? "usd").toLowerCase();
    const key = `${row.partner_id}:${currency}`;
    const group =
      grouped.get(key) ??
      ({ partnerId: row.partner_id as string, allocationIds: [], totalCents: 0, currency } satisfies Draftable);
    group.allocationIds.push(id);
    group.totalCents += num(row.amount_cents);
    grouped.set(key, group);
  }

  return { groups: [...grouped.values()], skippedLocked };
}

export async function getPayableSummary(): Promise<{
  rows: PayableSummaryRow[];
  skippedLocked: number;
  minPayoutCents: number;
}> {
  const { groups, skippedLocked } = await loadDraftablePayables();
  const minPayoutCents = getPartnerMinPayoutCents();
  const supabase = getSupabaseAdmin();

  const partners = new Map<string, Row>();
  for (const ids of chunk([...new Set(groups.map((group) => group.partnerId))])) {
    const { data, error } = await supabase
      .from("partners")
      .select("id, full_name, payout_eligible, payout_verification_status")
      .in("id", ids);
    if (error) dbError("Failed to load payable partners", error);
    for (const raw of data ?? []) partners.set((raw as Row).id as string, raw as Row);
  }

  return {
    skippedLocked,
    minPayoutCents,
    rows: groups
      .map((group) => {
        const partner = partners.get(group.partnerId);
        return {
          partnerId: group.partnerId,
          partnerName: str(partner?.full_name) || "Partner",
          payoutVerificationStatus: str(partner?.payout_verification_status) ?? "not_started",
          payoutEligible: partner?.payout_eligible === true,
          allocationCount: group.allocationIds.length,
          totalCents: group.totalCents,
          currency: group.currency,
          meetsMinimum: group.totalCents >= minPayoutCents,
        };
      })
      .sort((a, b) => b.totalCents - a.totalCents),
  };
}

export type DraftBatchResult =
  | {
      ok: true;
      batchId: string;
      itemCount: number;
      totalCents: number;
      currency: string;
      skippedBelowMinimum: number;
      skippedIneligible: number;
    }
  | { ok: false; reason: string };

/**
 * Creates a DRAFT batch from payable allocations of verified, payout-eligible partners above the
 * minimum. Allocations stay `payable` and are excluded from other open batches; no provider is
 * contacted and no commission status changes.
 */
export async function createDraftPayoutBatch(params: {
  provider: string;
}): Promise<DraftBatchResult> {
  const supabase = getSupabaseAdmin();
  const { groups } = await loadDraftablePayables();
  const minPayoutCents = getPartnerMinPayoutCents();

  const partners = new Map<string, Row>();
  for (const ids of chunk([...new Set(groups.map((group) => group.partnerId))])) {
    const { data, error } = await supabase
      .from("partners")
      .select("id, payout_eligible, payout_verification_status, account_status")
      .in("id", ids);
    if (error) dbError("Failed to load payable partners", error);
    for (const raw of data ?? []) partners.set((raw as Row).id as string, raw as Row);
  }

  let skippedBelowMinimum = 0;
  let skippedIneligible = 0;
  const eligible: Draftable[] = [];
  for (const group of groups) {
    const partner = partners.get(group.partnerId);
    const ok =
      partner?.payout_eligible === true &&
      partner?.payout_verification_status === "verified" &&
      partner?.account_status !== "restricted" &&
      partner?.account_status !== "closed";
    if (!ok) {
      skippedIneligible += 1;
      continue;
    }
    if (group.totalCents < minPayoutCents) {
      skippedBelowMinimum += 1;
      continue;
    }
    eligible.push(group);
  }

  if (!eligible.length) {
    return {
      ok: false,
      reason: `No eligible payables. Skipped ${skippedIneligible} not payout-ready and ${skippedBelowMinimum} below the minimum.`,
    };
  }

  // One batch per currency keeps totals unambiguous.
  const currency = eligible[0].currency;
  const batchGroups = eligible.filter((group) => group.currency === currency);
  const totalCents = batchGroups.reduce((sum, group) => sum + group.totalCents, 0);

  const { data: batch, error: batchError } = await supabase
    .from("partner_payout_batches")
    .insert({
      currency,
      status: "draft",
      provider: params.provider,
      total_cents: totalCents,
      metadata: { draftOnly: true, createdFrom: "admin" },
    })
    .select("id")
    .single();
  if (batchError) dbError("Failed to create payout batch", batchError);

  const batchId = batch.id as string;
  const { error: itemsError } = await supabase.from("partner_payout_items").insert(
    batchGroups.map((group) => ({
      batch_id: batchId,
      partner_id: group.partnerId,
      amount_cents: group.totalCents,
      currency,
      status: "pending",
      allocation_ids: group.allocationIds,
    }))
  );
  if (itemsError) {
    // Don't leave an empty batch behind.
    await supabase.from("partner_payout_batches").delete().eq("id", batchId);
    dbError("Failed to create payout items", itemsError);
  }

  return {
    ok: true,
    batchId,
    itemCount: batchGroups.length,
    totalCents,
    currency,
    skippedBelowMinimum,
    skippedIneligible,
  };
}

export async function cancelDraftPayoutBatch(
  batchId: string
): Promise<{ cancelled: boolean; status: string | null }> {
  const supabase = getSupabaseAdmin();
  const { data: batch, error } = await supabase
    .from("partner_payout_batches")
    .select("id, status")
    .eq("id", batchId)
    .maybeSingle();
  if (error) dbError("Failed to load payout batch", error);
  if (!batch) return { cancelled: false, status: null };
  if (batch.status !== "draft") return { cancelled: false, status: batch.status as string };

  const now = new Date().toISOString();
  const { data, error: updateError } = await supabase
    .from("partner_payout_batches")
    .update({ status: "cancelled", updated_at: now })
    .eq("id", batchId)
    .eq("status", "draft")
    .select("id");
  if (updateError) dbError("Failed to cancel payout batch", updateError);
  if ((data ?? []).length) {
    await supabase
      .from("partner_payout_items")
      .update({ status: "cancelled", updated_at: now })
      .eq("batch_id", batchId)
      .eq("status", "pending");
  }
  return { cancelled: (data ?? []).length > 0, status: "draft" };
}

// ---------------------------------------------------------------------------
// Travel introductions (staff workflow; manual reconciliation)
// ---------------------------------------------------------------------------

export const TRAVEL_STATUSES = [
  "submitted",
  "contacted",
  "quoted",
  "confirmed",
  "travelled",
  "cancelled",
  "commission_received",
  "closed",
] as const;
export type TravelStatus = (typeof TRAVEL_STATUSES)[number];

export type AdminTravelIntro = {
  id: string;
  partnerId: string;
  partnerName: string;
  travelerName: string;
  travelerEmail: string;
  destination: string | null;
  travelDates: string | null;
  partySize: string | null;
  budgetRange: string | null;
  status: TravelStatus;
  supplierReference: string | null;
  bookingReference: string | null;
  receivedCommissionCents: number | null;
  currency: string;
  staffNotes: string | null;
  createdAt: string;
  updatedAt: string;
};

export async function listAdminTravelIntros(
  options: { status?: string; limit?: number } = {}
): Promise<AdminTravelIntro[]> {
  let query = getSupabaseAdmin()
    .from("partner_travel_introductions")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 200, 1), 500));
  if (options.status && (TRAVEL_STATUSES as readonly string[]).includes(options.status)) {
    query = query.eq("status", options.status);
  }
  const { data, error } = await query;
  if (error) dbError("Failed to load travel introductions", error);

  const rows = (data ?? []) as Row[];
  const labels = await getPartnerLabels(rows.map((row) => row.partner_id as string));
  return rows.map((row) => ({
    id: row.id as string,
    partnerId: row.partner_id as string,
    partnerName: labels.get(row.partner_id as string)?.name ?? "Partner",
    travelerName: row.traveler_name as string,
    travelerEmail: row.traveler_email as string,
    destination: str(row.destination),
    travelDates: str(row.travel_dates),
    partySize: str(row.party_size),
    budgetRange: str(row.budget_range),
    status: row.status as TravelStatus,
    supplierReference: str(row.supplier_reference),
    bookingReference: str(row.booking_reference),
    receivedCommissionCents: nullableNum(row.received_commission_cents),
    currency: (str(row.currency) ?? "usd").toLowerCase(),
    staffNotes: str(row.staff_notes),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }));
}

export type TravelUpdateInput = {
  id: string;
  status: TravelStatus;
  supplierReference: string | null;
  bookingReference: string | null;
  receivedCommissionCents: number | null;
  staffNotes: string | null;
};

export async function updateTravelIntro(
  input: TravelUpdateInput
): Promise<{ previousStatus: TravelStatus; partnerId: string; changedFields: string[] }> {
  const supabase = getSupabaseAdmin();
  const { data: existing, error } = await supabase
    .from("partner_travel_introductions")
    .select("*")
    .eq("id", input.id)
    .maybeSingle();
  if (error) dbError("Failed to load travel introduction", error);
  if (!existing) throw new PartnerError("partner_not_found", "Travel introduction not found");

  const now = new Date().toISOString();
  const previousStatus = existing.status as TravelStatus;
  const timeline = Array.isArray(existing.status_timeline)
    ? [...(existing.status_timeline as unknown[])]
    : [];
  if (previousStatus !== input.status) {
    timeline.push({ status: input.status, at: now, by: "staff" });
  }

  const patch = {
    status: input.status,
    supplier_reference: input.supplierReference,
    booking_reference: input.bookingReference,
    received_commission_cents: input.receivedCommissionCents,
    staff_notes: input.staffNotes,
    status_timeline: timeline,
    updated_at: now,
  };

  const changedFields = (
    [
      ["status", existing.status, patch.status],
      ["supplierReference", existing.supplier_reference, patch.supplier_reference],
      ["bookingReference", existing.booking_reference, patch.booking_reference],
      ["receivedCommissionCents", existing.received_commission_cents, patch.received_commission_cents],
      ["staffNotes", existing.staff_notes, patch.staff_notes],
    ] as const
  )
    .filter(([, before, after]) => (before ?? null) !== (after ?? null))
    .map(([field]) => field);

  const { error: updateError } = await supabase
    .from("partner_travel_introductions")
    .update(patch)
    .eq("id", input.id);
  if (updateError) dbError("Failed to update travel introduction", updateError);

  return { previousStatus, partnerId: existing.partner_id as string, changedFields };
}

// ---------------------------------------------------------------------------
// Campaign opportunities
// ---------------------------------------------------------------------------

export const OPPORTUNITY_STATUSES = [
  "registered",
  "duplicate_review",
  "outreach",
  "interested",
  "qualified",
  "proposal_internal",
  "proposal_sent",
  "agreement_signed",
  "client_paid",
  "creator_confirmed",
  "in_delivery",
  "completed",
  "commission_settled",
  "closed_lost",
] as const;
export type AdminOpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];

export type AdminOpportunity = {
  id: string;
  partnerId: string;
  partnerName: string;
  companyName: string;
  propertyName: string | null;
  contactName: string;
  contactEmail: string;
  status: AdminOpportunityStatus;
  budgetRange: string | null;
  needs: string | null;
  ownershipExpiresAt: string | null;
  duplicateOfId: string | null;
  agencyFeeCents: number | null;
  partnerCommissionCents: number | null;
  creatorFeesCents: number | null;
  productionCostsCents: number | null;
  adSpendCents: number | null;
  passThroughCents: number | null;
  currency: string;
  staffNotes: string | null;
  createdAt: string;
  updatedAt: string;
};

export async function listAdminOpportunities(
  options: { status?: string; limit?: number } = {}
): Promise<AdminOpportunity[]> {
  let query = getSupabaseAdmin()
    .from("partner_opportunities")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 200, 1), 500));
  if (options.status && (OPPORTUNITY_STATUSES as readonly string[]).includes(options.status)) {
    query = query.eq("status", options.status);
  }
  const { data, error } = await query;
  if (error) dbError("Failed to load opportunities", error);

  const rows = (data ?? []) as Row[];
  const labels = await getPartnerLabels(rows.map((row) => row.partner_id as string));
  return rows.map((row) => ({
    id: row.id as string,
    partnerId: row.partner_id as string,
    partnerName: labels.get(row.partner_id as string)?.name ?? "Partner",
    companyName: row.company_name as string,
    propertyName: str(row.property_name),
    contactName: row.contact_name as string,
    contactEmail: row.contact_email as string,
    status: row.status as AdminOpportunityStatus,
    budgetRange: str(row.budget_range),
    needs: str(row.needs),
    ownershipExpiresAt: str(row.ownership_expires_at),
    duplicateOfId: str(row.duplicate_of_id),
    agencyFeeCents: nullableNum(row.agency_fee_cents),
    partnerCommissionCents: nullableNum(row.partner_commission_cents),
    creatorFeesCents: nullableNum(row.creator_fees_cents),
    productionCostsCents: nullableNum(row.production_costs_cents),
    adSpendCents: nullableNum(row.ad_spend_cents),
    passThroughCents: nullableNum(row.pass_through_cents),
    currency: (str(row.currency) ?? "usd").toLowerCase(),
    staffNotes: str(row.staff_notes),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }));
}

export type OpportunityUpdateInput = {
  id: string;
  status: AdminOpportunityStatus;
  agencyFeeCents: number | null;
  /** undefined = leave unchanged (caller lacks finance rights or campaign commissions are off). */
  partnerCommissionCents?: number | null;
  creatorFeesCents: number | null;
  productionCostsCents: number | null;
  adSpendCents: number | null;
  passThroughCents: number | null;
  staffNotes: string | null;
  /** "keep" leaves duplicate_of_id; "clear" removes it; an id sets it. */
  duplicateOfId?: "keep" | "clear" | string;
};

export async function getOpportunityStatus(
  id: string
): Promise<{ status: AdminOpportunityStatus; partnerId: string } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_opportunities")
    .select("status, partner_id")
    .eq("id", id)
    .maybeSingle();
  if (error) dbError("Failed to load opportunity", error);
  return data
    ? { status: data.status as AdminOpportunityStatus, partnerId: data.partner_id as string }
    : null;
}

export async function updateOpportunity(
  input: OpportunityUpdateInput
): Promise<{ previousStatus: AdminOpportunityStatus; partnerId: string; changedFields: string[] }> {
  const supabase = getSupabaseAdmin();
  const { data: existing, error } = await supabase
    .from("partner_opportunities")
    .select("*")
    .eq("id", input.id)
    .maybeSingle();
  if (error) dbError("Failed to load opportunity", error);
  if (!existing) throw new PartnerError("partner_not_found", "Opportunity not found");

  const now = new Date().toISOString();
  const previousStatus = existing.status as AdminOpportunityStatus;
  const timeline = Array.isArray(existing.status_timeline)
    ? [...(existing.status_timeline as unknown[])]
    : [];
  if (previousStatus !== input.status) {
    timeline.push({ status: input.status, at: now, by: "staff" });
  }

  const patch: Record<string, unknown> = {
    status: input.status,
    agency_fee_cents: input.agencyFeeCents,
    creator_fees_cents: input.creatorFeesCents,
    production_costs_cents: input.productionCostsCents,
    ad_spend_cents: input.adSpendCents,
    pass_through_cents: input.passThroughCents,
    staff_notes: input.staffNotes,
    status_timeline: timeline,
    updated_at: now,
  };
  if (input.partnerCommissionCents !== undefined) {
    patch.partner_commission_cents = input.partnerCommissionCents;
  }
  if (input.duplicateOfId === "clear") {
    patch.duplicate_of_id = null;
  } else if (input.duplicateOfId && input.duplicateOfId !== "keep") {
    patch.duplicate_of_id = input.duplicateOfId;
  }

  const changedFields = Object.entries(patch)
    .filter(([key]) => key !== "status_timeline" && key !== "updated_at")
    .filter(([key, value]) => (existing[key] ?? null) !== (value ?? null))
    .map(([key]) => key);

  const { error: updateError } = await supabase
    .from("partner_opportunities")
    .update(patch)
    .eq("id", input.id);
  if (updateError) dbError("Failed to update opportunity", updateError);

  return { previousStatus, partnerId: existing.partner_id as string, changedFields };
}

// ---------------------------------------------------------------------------
// Exceptions
// ---------------------------------------------------------------------------

export type AdminException = {
  id: string;
  kind: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "in_review" | "resolved" | "dismissed";
  partnerId: string | null;
  partnerName: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  title: string;
  detail: string;
  resolutionNotes: string | null;
  createdAt: string;
  updatedAt: string;
};

export async function listAdminExceptions(
  options: { status?: string; limit?: number } = {}
): Promise<AdminException[]> {
  let query = getSupabaseAdmin()
    .from("partner_exceptions")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 200, 1), 500));

  if (options.status === "active") {
    query = query.in("status", ["open", "in_review"]);
  } else if (
    options.status &&
    ["open", "in_review", "resolved", "dismissed"].includes(options.status)
  ) {
    query = query.eq("status", options.status);
  }

  const { data, error } = await query;
  if (error) dbError("Failed to load exceptions", error);

  const rows = (data ?? []) as Row[];
  const labels = await getPartnerLabels(
    rows.map((row) => str(row.partner_id)).filter((id): id is string => Boolean(id))
  );
  return rows.map((row) => ({
    id: row.id as string,
    kind: row.kind as string,
    severity: row.severity as AdminException["severity"],
    status: row.status as AdminException["status"],
    partnerId: str(row.partner_id),
    partnerName: str(row.partner_id) ? (labels.get(row.partner_id as string)?.name ?? null) : null,
    relatedEntityType: str(row.related_entity_type),
    relatedEntityId: str(row.related_entity_id),
    title: row.title as string,
    detail: str(row.detail) ?? "",
    resolutionNotes: str(row.resolution_notes),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }));
}

/** Exceptions about money need finance rights to resolve. */
export function isFinanceException(kind: string): boolean {
  return /commission|payout|clawback|refund|dispute|ledger/i.test(kind);
}

export async function getExceptionKind(
  id: string
): Promise<{ kind: string; status: string; partnerId: string | null } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_exceptions")
    .select("kind, status, partner_id")
    .eq("id", id)
    .maybeSingle();
  if (error) dbError("Failed to load exception", error);
  return data
    ? {
        kind: data.kind as string,
        status: data.status as string,
        partnerId: (data.partner_id as string | null) ?? null,
      }
    : null;
}

export async function updateException(params: {
  id: string;
  status: "in_review" | "resolved" | "dismissed";
  resolutionNotes: string | null;
}): Promise<{ updated: boolean }> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_exceptions")
    .update({
      status: params.status,
      resolution_notes: params.resolutionNotes,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.id)
    .in("status", ["open", "in_review"])
    .select("id");
  if (error) dbError("Failed to update exception", error);
  return { updated: (data ?? []).length > 0 };
}

export async function countOpenExceptions(): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from("partner_exceptions")
    .select("id", { count: "exact", head: true })
    .in("status", ["open", "in_review"]);
  if (error) dbError("Failed to count exceptions", error);
  return count ?? 0;
}

// ---------------------------------------------------------------------------
// Audit log (sanitized for display)
// ---------------------------------------------------------------------------

export type AdminAuditEvent = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: string | null;
  details: string;
};

const SENSITIVE_WORDS = new Set([
  "secret",
  "token",
  "password",
  "passcode",
  "pin",
  "code",
  "hash",
  "signature",
  "authorization",
  "cookie",
  "phone",
  "ip",
  "key",
  "ref",
  "reference",
  "iban",
  "routing",
  "ssn",
]);

function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function isSensitiveKey(key: string): boolean {
  return keyWords(key).some((word) => SENSITIVE_WORDS.has(word));
}

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    return value.replace(EMAIL_PATTERN, (email) => maskEmail(email) ?? "•••").slice(0, 240);
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 2) return "…";
  if (Array.isArray(value)) {
    return value.length > 8
      ? `[${value.length} items]`
      : value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Row)) {
      if (isSensitiveKey(key)) continue;
      out[key] = sanitizeValue(inner, depth + 1);
    }
    return out;
  }
  return null;
}

/** Strips credential-like keys, masks emails, and bounds size. Exported for tests. */
export function sanitizeAuditMetadata(metadata: unknown): string {
  if (!metadata || typeof metadata !== "object") return "";
  const cleaned = sanitizeValue(metadata, 0);
  if (!cleaned || typeof cleaned !== "object" || !Object.keys(cleaned as object).length) return "";
  const text = JSON.stringify(cleaned);
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}

export async function listAdminAuditEvents(
  options: { action?: string; entityType?: string; limit?: number } = {}
): Promise<AdminAuditEvent[]> {
  let query = getSupabaseAdmin()
    .from("partner_audit_events")
    .select("id, actor_email, action, entity_type, entity_id, metadata, created_at")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(options.limit ?? 200, 1), 500));

  const action = options.action?.replace(/[^a-zA-Z0-9_.\-]/g, "");
  if (action) query = query.ilike("action", `${action}%`);
  const entityType = options.entityType?.replace(/[^a-zA-Z0-9_.\-]/g, "");
  if (entityType) query = query.eq("entity_type", entityType);

  const { data, error } = await query;
  if (error) dbError("Failed to load audit events", error);

  return ((data ?? []) as Row[]).map((row) => ({
    id: row.id as string,
    createdAt: row.created_at as string,
    action: row.action as string,
    entityType: row.entity_type as string,
    entityId: str(row.entity_id),
    actor: str(row.actor_email) ? (maskEmail(str(row.actor_email)) ?? "staff") : null,
    details: sanitizeAuditMetadata(row.metadata),
  }));
}
