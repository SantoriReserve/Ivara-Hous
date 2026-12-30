import { randomUUID } from "crypto";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const LEDGER_ACCOUNT_CODES = {
  commissionsPayable: "commissions_payable",
  commissionExpense: "commission_expense",
} as const;

const ACCOUNT_NAMES: Record<string, string> = {
  commissions_payable: "Partner commissions payable",
  commission_expense: "Partner commission expense",
};

export type LedgerAccount = {
  id: string;
  partnerId: string | null;
  accountCode: string;
  currency: string;
};

export type LedgerEntryInput = {
  accountCode: string;
  /** null = company-level account */
  partnerId: string | null;
  direction: "debit" | "credit";
  amountCents: number;
  entryType: string;
  purchaseId?: string | null;
  compensationPlanId?: string | null;
  compensationPlanVersion?: number | null;
  currency?: string;
  status?: "pending" | "posted" | "void";
  description?: string;
  metadata?: Record<string, unknown>;
};

export type PostEntriesResult = {
  entryGroupId: string;
  duplicate: boolean;
};

export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerError";
  }
}

function normalizeCurrency(currency: string | undefined): string {
  return (currency ?? "usd").trim().toLowerCase();
}

async function findAccount(
  partnerId: string | null,
  accountCode: string,
  currency: string
): Promise<LedgerAccount | null> {
  let query = getSupabaseAdmin()
    .from("partner_ledger_accounts")
    .select("id, partner_id, account_code, currency")
    .eq("account_code", accountCode)
    .eq("currency", currency)
    .order("id", { ascending: true })
    .limit(1);

  query = partnerId ? query.eq("partner_id", partnerId) : query.is("partner_id", null);

  const { data, error } = await query.maybeSingle();
  if (error) {
    throw new LedgerError(`Failed to load ledger account: ${error.message}`);
  }

  return data
    ? {
        id: data.id as string,
        partnerId: (data.partner_id as string | null) ?? null,
        accountCode: data.account_code as string,
        currency: data.currency as string,
      }
    : null;
}

async function ensureAccount(
  partnerId: string | null,
  accountCode: string,
  currency: string
): Promise<LedgerAccount> {
  const existing = await findAccount(partnerId, accountCode, currency);
  if (existing) {
    return existing;
  }

  const { error } = await getSupabaseAdmin()
    .from("partner_ledger_accounts")
    .insert({
      partner_id: partnerId,
      account_code: accountCode,
      currency,
      name: ACCOUNT_NAMES[accountCode] ?? accountCode,
    });

  if (error && error.code !== "23505") {
    throw new LedgerError(`Failed to create ledger account: ${error.message}`);
  }

  const created = await findAccount(partnerId, accountCode, currency);
  if (!created) {
    throw new LedgerError("Ledger account could not be resolved after creation");
  }
  return created;
}

/** Ensures the partner payable account exists, plus the company-level expense account. */
export async function ensurePartnerLedgerAccounts(
  partnerId: string,
  currency: string
): Promise<{ payable: LedgerAccount; companyExpense: LedgerAccount }> {
  const normalized = normalizeCurrency(currency);
  const [payable, companyExpense] = await Promise.all([
    ensureAccount(partnerId, LEDGER_ACCOUNT_CODES.commissionsPayable, normalized),
    ensureAccount(null, LEDGER_ACCOUNT_CODES.commissionExpense, normalized),
  ]);

  return { payable, companyExpense };
}

export function assertBalanced(entries: readonly LedgerEntryInput[]): void {
  if (entries.length < 2) {
    throw new LedgerError("A ledger entry group needs at least two entries");
  }

  const totals = new Map<string, { debit: number; credit: number }>();
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.amountCents) || entry.amountCents <= 0) {
      throw new LedgerError("Ledger amounts must be positive integer cents");
    }

    const currency = normalizeCurrency(entry.currency);
    const total = totals.get(currency) ?? { debit: 0, credit: 0 };
    total[entry.direction] += entry.amountCents;
    totals.set(currency, total);
  }

  for (const [currency, total] of totals) {
    if (total.debit !== total.credit) {
      throw new LedgerError(
        `Unbalanced ledger group for ${currency}: debits ${total.debit} != credits ${total.credit}`
      );
    }
  }
}

async function findExistingGroup(idempotencyKey: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_ledger_entries")
    .select("entry_group_id")
    .eq("idempotency_key", `${idempotencyKey}:0`)
    .maybeSingle();

  if (error) {
    throw new LedgerError(`Failed to check ledger idempotency: ${error.message}`);
  }

  return (data?.entry_group_id as string | undefined) ?? null;
}

/**
 * Posts a balanced entry group in one insert. Replays with the same
 * idempotencyKey return the original group instead of double-posting.
 */
export async function postBalancedEntries(params: {
  entryGroupId?: string;
  entries: LedgerEntryInput[];
  idempotencyKey: string;
}): Promise<PostEntriesResult> {
  assertBalanced(params.entries);

  const existingGroup = await findExistingGroup(params.idempotencyKey);
  if (existingGroup) {
    return { entryGroupId: existingGroup, duplicate: true };
  }

  const entryGroupId = params.entryGroupId ?? randomUUID();
  const accountCache = new Map<string, LedgerAccount>();

  const rows = [];
  for (const [index, entry] of params.entries.entries()) {
    const currency = normalizeCurrency(entry.currency);
    const cacheKey = `${entry.partnerId ?? "company"}:${entry.accountCode}:${currency}`;
    let account = accountCache.get(cacheKey);
    if (!account) {
      account = await ensureAccount(entry.partnerId, entry.accountCode, currency);
      accountCache.set(cacheKey, account);
    }

    rows.push({
      entry_group_id: entryGroupId,
      account_id: account.id,
      partner_id: entry.partnerId,
      direction: entry.direction,
      amount_cents: entry.amountCents,
      currency,
      entry_type: entry.entryType,
      status: entry.status ?? "posted",
      purchase_id: entry.purchaseId ?? null,
      compensation_plan_id: entry.compensationPlanId ?? null,
      compensation_plan_version: entry.compensationPlanVersion ?? null,
      idempotency_key: `${params.idempotencyKey}:${index}`,
      description: entry.description ?? "",
      metadata: entry.metadata ?? {},
    });
  }

  const { error } = await getSupabaseAdmin().from("partner_ledger_entries").insert(rows);
  if (error) {
    if (error.code === "23505") {
      const raced = await findExistingGroup(params.idempotencyKey);
      if (raced) {
        return { entryGroupId: raced, duplicate: true };
      }
    }
    throw new LedgerError(`Failed to post ledger entries: ${error.message}`);
  }

  return { entryGroupId, duplicate: false };
}
