import {
  getPartnerMinPayoutCents,
  getStripeSecretKeyMode,
} from "@/lib/partner/partner-config";
import { writeAuditEvent } from "@/lib/partner/partner-audit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const PRODUCTION_SUPABASE_HOST = "plwxhpfanbfoomqswhir.supabase.co";
const PREVIEW_PROVIDER = "test-preview";

export type SimulatedPayoutStep = "scheduled" | "submitted" | "failed" | "recovered" | "confirmed";

/**
 * Local preview only. These states never represent bank settlement.
 * "confirmed" means the labeled test simulation finished, not that money moved.
 */
export function isTestMoneyPreviewEnabled(): boolean {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const local = site.includes("127.0.0.1") || site.includes("localhost");
  return getStripeSecretKeyMode() === "test" && local && process.env.PARTNER_PAYOUTS_ENABLED !== "true";
}

export function nextSimulatedPayoutStep(current: SimulatedPayoutStep): SimulatedPayoutStep {
  if (current === "scheduled") return "submitted";
  if (current === "submitted") return "failed";
  if (current === "failed") return "recovered";
  return "confirmed";
}

export function simulatedPayoutLabel(step: SimulatedPayoutStep): string {
  switch (step) {
    case "scheduled":
      return "Test money scheduled. No provider was contacted.";
    case "submitted":
      return "Test submission recorded. This is not paid.";
    case "failed":
      return "Test payment failed. The amount returns to payable for recovery.";
    case "recovered":
      return "Test recovery restored the amount to payable.";
    case "confirmed":
      return "Test simulation confirmed. No real money moved.";
  }
}

export function applyNegativeBalance(input: {
  payableCents: number;
  clawbackCents: number;
}): { payableCents: number; remainingClawbackCents: number } {
  const offset = Math.min(Math.max(input.payableCents, 0), Math.max(input.clawbackCents, 0));
  return {
    payableCents: Math.max(input.payableCents, 0) - offset,
    remainingClawbackCents: Math.max(input.clawbackCents, 0) - offset,
  };
}

export function assertTestMoneyPreviewAllowed(): void {
  if (!isTestMoneyPreviewEnabled()) {
    throw new Error("Labeled test-money preview is available only on the local Stripe test environment.");
  }
  const host = (() => {
    try {
      return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host;
    } catch {
      return "";
    }
  })();
  if (!host || host === PRODUCTION_SUPABASE_HOST) {
    throw new Error("Refusing test-money preview against production.");
  }
  if (process.env.PARTNER_PAYOUTS_ENABLED === "true") {
    throw new Error("Live payouts must stay disabled during the test-money preview.");
  }
  if (process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED === "true") {
    throw new Error("Live attributed payments must stay disabled during the test-money preview.");
  }
}

export type TestMoneyPreviewPhase = "fail" | "complete";

export type TestMoneyPreviewResult = {
  phase: TestMoneyPreviewPhase;
  batchId: string | null;
  partnerCount: number;
  totalCents: number;
  skippedBelowMinimum: number;
  message: string;
};

type PayableGroup = {
  partnerId: string;
  allocationIds: string[];
  totalCents: number;
  currency: string;
};

async function loadTestAccountIds(): Promise<Set<string>> {
  const { data, error } = await getSupabaseAdmin()
    .from("partners")
    .select("id, username")
    .eq("is_test_account", true)
    .like("username", "preview-%")
    .not("account_status", "in", "(restricted,closed)");
  if (error) throw new Error(`Failed to load test partners: ${error.message}`);
  return new Set((data ?? []).map((row) => row.id as string));
}

async function markTestAccountCommissionsPayable(testIds: Set<string>): Promise<number> {
  if (testIds.size === 0) return 0;
  const now = new Date().toISOString();
  const supabase = getSupabaseAdmin();
  const { error: approveError } = await supabase
    .from("partner_commission_allocations")
    .update({ status: "approved", approved_at: now, updated_at: now })
    .eq("status", "pending")
    .in("partner_id", [...testIds]);
  if (approveError) {
    throw new Error(`Failed to approve test commissions: ${approveError.message}`);
  }
  const { data, error } = await supabase
    .from("partner_commission_allocations")
    .update({ status: "payable", payable_at: now, updated_at: now })
    .eq("status", "approved")
    .in("partner_id", [...testIds])
    .select("id");
  if (error) throw new Error(`Failed to mark test commissions payable: ${error.message}`);
  return (data ?? []).length;
}

async function loadClawbackCents(partnerId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_commission_allocations")
    .select("metadata")
    .eq("partner_id", partnerId);
  if (error) throw new Error(`Failed to load clawbacks: ${error.message}`);
  return (data ?? []).reduce((sum, row) => {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    return sum + Number(metadata.clawbackCents ?? 0);
  }, 0);
}

async function loadPreviewPayables(testIds: Set<string>): Promise<{
  groups: PayableGroup[];
  skippedBelowMinimum: number;
}> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_commission_allocations")
    .select("id, partner_id, amount_cents, currency")
    .eq("status", "payable")
    .gt("amount_cents", 0)
    .in("partner_id", [...testIds]);
  if (error) throw new Error(`Failed to load preview payables: ${error.message}`);

  const grouped = new Map<string, PayableGroup>();
  for (const row of data ?? []) {
    const partnerId = row.partner_id as string;
    const currency = String(row.currency ?? "usd").toLowerCase();
    const key = `${partnerId}:${currency}`;
    const group = grouped.get(key) ?? {
      partnerId,
      allocationIds: [],
      totalCents: 0,
      currency,
    };
    group.allocationIds.push(row.id as string);
    group.totalCents += Number(row.amount_cents);
    grouped.set(key, group);
  }

  const minPayoutCents = getPartnerMinPayoutCents();
  const groups: PayableGroup[] = [];
  let skippedBelowMinimum = 0;
  for (const group of grouped.values()) {
    const clawback = await loadClawbackCents(group.partnerId);
    const net = applyNegativeBalance({
      payableCents: group.totalCents,
      clawbackCents: clawback,
    }).payableCents;
    if (net < minPayoutCents) {
      skippedBelowMinimum += 1;
      continue;
    }
    groups.push({ ...group, totalCents: net });
  }
  return { groups, skippedBelowMinimum };
}

async function setAllocationStatus(
  ids: string[],
  from: string,
  to: string
): Promise<void> {
  if (ids.length === 0) return;
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: to, updated_at: now };
  if (to === "paid") patch.paid_at = now;
  if (to === "payable") patch.payable_at = now;
  const { error } = await getSupabaseAdmin()
    .from("partner_commission_allocations")
    .update(patch)
    .in("id", ids)
    .eq("status", from);
  if (error) throw new Error(`Failed to update commission status: ${error.message}`);
}

/**
 * Isolated labeled preview only. Walks the ledger through a failed test payout
 * or a confirmed test completion. Never contacts a bank and never enables live flags.
 */
export async function runLabeledTestPayoutPreview(
  phase: TestMoneyPreviewPhase
): Promise<TestMoneyPreviewResult> {
  assertTestMoneyPreviewAllowed();
  const testIds = await loadTestAccountIds();
  await markTestAccountCommissionsPayable(testIds);
  const { groups, skippedBelowMinimum } = await loadPreviewPayables(testIds);

  if (groups.length === 0) {
    return {
      phase,
      batchId: null,
      partnerCount: 0,
      totalCents: 0,
      skippedBelowMinimum,
      message:
        "No test-account payables meet the configured minimum after clawbacks. Test money was not marked paid.",
    };
  }

  const supabase = getSupabaseAdmin();
  const currency = groups[0].currency;
  const batchGroups = groups.filter((group) => group.currency === currency);
  const totalCents = batchGroups.reduce((sum, group) => sum + group.totalCents, 0);
  const now = new Date().toISOString();

  const { data: batch, error: batchError } = await supabase
    .from("partner_payout_batches")
    .insert({
      currency,
      status: "processing",
      provider: PREVIEW_PROVIDER,
      total_cents: totalCents,
      processed_at: now,
      metadata: {
        testMoney: true,
        movesRealMoney: false,
        phase,
        label: "TEST MONEY — no bank transfer",
      },
    })
    .select("id")
    .single();
  if (batchError) throw new Error(`Failed to create test payout batch: ${batchError.message}`);

  const batchId = batch.id as string;
  const { data: items, error: itemsError } = await supabase
    .from("partner_payout_items")
    .insert(
      batchGroups.map((group) => ({
        batch_id: batchId,
        partner_id: group.partnerId,
        amount_cents: group.totalCents,
        currency,
        status: "initiated",
        provider_ref: `test_preview_${batchId.slice(0, 8)}_${group.partnerId.slice(0, 8)}`,
        allocation_ids: group.allocationIds,
      }))
    )
    .select("id, allocation_ids");
  if (itemsError) throw new Error(`Failed to create test payout items: ${itemsError.message}`);

  for (const group of batchGroups) {
    await setAllocationStatus(group.allocationIds, "payable", "payout_initiated");
  }

  if (phase === "fail") {
    await supabase
      .from("partner_payout_items")
      .update({
        status: "failed",
        failure_reason: "Simulated provider failure. Test money returned to payable.",
        updated_at: now,
      })
      .eq("batch_id", batchId);
    await supabase
      .from("partner_payout_batches")
      .update({
        status: "failed",
        failure_reason: "Simulated provider failure. Test money is recoverable.",
        updated_at: now,
      })
      .eq("id", batchId);
    for (const group of batchGroups) {
      await setAllocationStatus(group.allocationIds, "payout_initiated", "payable");
    }
  } else {
    await supabase
      .from("partner_payout_items")
      .update({ status: "paid", updated_at: now })
      .eq("batch_id", batchId);
    await supabase
      .from("partner_payout_batches")
      .update({ status: "paid", updated_at: now })
      .eq("id", batchId);
    for (const group of batchGroups) {
      await setAllocationStatus(group.allocationIds, "payout_initiated", "paid");
    }
  }

  await writeAuditEvent({
    actorEmail: "system:test-money-preview",
    action: phase === "fail" ? "payout.test_preview_failed" : "payout.test_preview_confirmed",
    entityType: "payout_batch",
    entityId: batchId,
    metadata: {
      testMoney: true,
      movesRealMoney: false,
      partnerCount: batchGroups.length,
      totalCents,
      skippedBelowMinimum,
      itemCount: (items ?? []).length,
    },
  });

  return {
    phase,
    batchId,
    partnerCount: batchGroups.length,
    totalCents,
    skippedBelowMinimum,
    message:
      phase === "fail"
        ? "Test payout failed on purpose. Amounts returned to payable. No real money moved."
        : "Test payout simulation confirmed. No real money moved.",
  };
}

export async function restoreFailedPayoutsToPayable(): Promise<{ restoredCount: number }> {
  const supabase = getSupabaseAdmin();
  const { data: items, error } = await supabase
    .from("partner_payout_items")
    .select("id, allocation_ids, status")
    .eq("status", "failed")
    .limit(500);
  if (error) throw new Error(`Failed to load failed payouts: ${error.message}`);

  let restoredCount = 0;
  for (const item of items ?? []) {
    const allocationIds = ((item.allocation_ids as string[] | null) ?? []).filter(Boolean);
    if (allocationIds.length === 0) continue;
    await setAllocationStatus(allocationIds, "payout_initiated", "payable");
    restoredCount += 1;
  }
  return { restoredCount };
}

export async function listInitiatedPayoutItems(): Promise<
  Array<{ id: string; partnerId: string; amountCents: number; providerRef: string | null }>
> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_payout_items")
    .select("id, partner_id, amount_cents, provider_ref")
    .eq("status", "initiated")
    .limit(200);
  if (error) throw new Error(`Failed to load unreconciled payouts: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id as string,
    partnerId: row.partner_id as string,
    amountCents: row.amount_cents as number,
    providerRef: (row.provider_ref as string | null) ?? null,
  }));
}
