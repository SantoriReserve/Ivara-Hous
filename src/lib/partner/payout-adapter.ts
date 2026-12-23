import { createHmac, timingSafeEqual } from "crypto";
import { isPartnerPayoutsEnabled } from "@/lib/partner/partner-config";

export type PayoutProviderCapabilities = {
  supportsWebhooks: boolean;
  supportsBatchPayouts: boolean;
  supportsReconciliation: boolean;
  supportsInternational: boolean;
  requiresPartnerOnboarding: boolean;
  movesRealMoney: boolean;
};

export type PayoutInstruction = {
  payoutItemId: string;
  partnerId: string;
  amountCents: number;
  currency: string;
  idempotencyKey: string;
  partnerAccountRef?: string | null;
  description?: string;
};

export type InitiatePayoutResult =
  | { ok: true; providerRef: string; status: "initiated" | "paid"; synthetic: boolean }
  | { ok: false; reason: string; retryable?: boolean };

export type PayoutWebhookEvent = {
  id: string;
  type: string;
  providerRef: string | null;
  status: "initiated" | "paid" | "failed" | null;
};

export type VerifyWebhookResult =
  | { ok: true; event: PayoutWebhookEvent }
  | { ok: false; reason: string };

export type ReconcileItem = {
  providerRef: string;
  status: "initiated" | "paid" | "failed" | "unknown";
  amountCents: number;
  currency: string;
};

export type ReconcileResult =
  | { ok: true; items: ReconcileItem[] }
  | { ok: false; reason: string };

export type PayoutProviderAdapter = {
  readonly id: string;
  readonly capabilities: PayoutProviderCapabilities;
  verifyWebhook(input: {
    rawBody: string;
    headers: Headers | Record<string, string | undefined>;
  }): Promise<VerifyWebhookResult>;
  initiatePayout(instruction: PayoutInstruction): Promise<InitiatePayoutResult>;
  reconcile(input: { providerRefs?: string[]; since?: Date }): Promise<ReconcileResult>;
};

export class DisabledPayoutAdapter implements PayoutProviderAdapter {
  readonly id = "disabled";
  readonly capabilities: PayoutProviderCapabilities = {
    supportsWebhooks: false,
    supportsBatchPayouts: false,
    supportsReconciliation: false,
    supportsInternational: false,
    requiresPartnerOnboarding: false,
    movesRealMoney: false,
  };

  async verifyWebhook(): Promise<VerifyWebhookResult> {
    return { ok: false, reason: "payouts_disabled" };
  }

  async initiatePayout(_instruction: PayoutInstruction): Promise<InitiatePayoutResult> {
    return { ok: false, reason: "payouts_disabled" };
  }

  async reconcile(): Promise<ReconcileResult> {
    return { ok: false, reason: "payouts_disabled" };
  }
}

function readHeader(
  headers: Headers | Record<string, string | undefined>,
  name: string
): string | null {
  if (headers instanceof Headers) {
    return headers.get(name);
  }
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  return key ? (headers[key] ?? null) : null;
}

/**
 * Synthetic provider for dry runs and tests. It never contacts a bank or moves real money,
 * regardless of PARTNER_PAYOUTS_ENABLED.
 */
export class TestPayoutAdapter implements PayoutProviderAdapter {
  readonly id = "test";
  readonly capabilities: PayoutProviderCapabilities = {
    supportsWebhooks: true,
    supportsBatchPayouts: true,
    supportsReconciliation: true,
    supportsInternational: true,
    requiresPartnerOnboarding: false,
    movesRealMoney: false,
  };

  async verifyWebhook(input: {
    rawBody: string;
    headers: Headers | Record<string, string | undefined>;
  }): Promise<VerifyWebhookResult> {
    const secret = process.env.PARTNER_PAYOUT_WEBHOOK_SECRET;
    if (!secret) {
      return { ok: false, reason: "webhook_secret_not_configured" };
    }

    const signature = readHeader(input.headers, "x-ivara-test-signature");
    if (!signature) {
      return { ok: false, reason: "missing_signature" };
    }

    const expected = createHmac("sha256", secret).update(input.rawBody).digest("hex");
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { ok: false, reason: "invalid_signature" };
    }

    try {
      const parsed = JSON.parse(input.rawBody) as Partial<PayoutWebhookEvent>;
      if (typeof parsed.id !== "string" || typeof parsed.type !== "string") {
        return { ok: false, reason: "invalid_payload" };
      }
      return {
        ok: true,
        event: {
          id: parsed.id,
          type: parsed.type,
          providerRef: parsed.providerRef ?? null,
          status: parsed.status ?? null,
        },
      };
    } catch {
      return { ok: false, reason: "invalid_payload" };
    }
  }

  async initiatePayout(instruction: PayoutInstruction): Promise<InitiatePayoutResult> {
    if (!Number.isSafeInteger(instruction.amountCents) || instruction.amountCents <= 0) {
      return { ok: false, reason: "invalid_amount" };
    }

    const digest = createHmac("sha256", "ivara-test-payout")
      .update(instruction.idempotencyKey)
      .digest("hex")
      .slice(0, 16);

    return { ok: true, providerRef: `test_${digest}`, status: "paid", synthetic: true };
  }

  async reconcile(input: { providerRefs?: string[] }): Promise<ReconcileResult> {
    return {
      ok: true,
      items: (input.providerRefs ?? []).map((providerRef) => ({
        providerRef,
        status: "paid" as const,
        amountCents: 0,
        currency: "usd",
      })),
    };
  }
}

/**
 * Disabled unless PARTNER_PAYOUTS_ENABLED is true AND PARTNER_PAYOUT_PROVIDER names a
 * supported adapter. Only `test` (synthetic, no real money) exists today; real providers
 * must be added here after legal and provider approval.
 */
export function getPayoutAdapter(): PayoutProviderAdapter {
  if (!isPartnerPayoutsEnabled()) {
    return new DisabledPayoutAdapter();
  }

  const provider = (process.env.PARTNER_PAYOUT_PROVIDER ?? "").trim().toLowerCase();
  if (provider === "test") {
    return new TestPayoutAdapter();
  }

  if (provider) {
    console.warn(`[payout-adapter] Unsupported PARTNER_PAYOUT_PROVIDER "${provider}"; payouts stay disabled`);
  }
  return new DisabledPayoutAdapter();
}
