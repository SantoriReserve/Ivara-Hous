import { holdCommissionsForDispute } from "@/lib/partner/commission-dispute";
import { reverseCommissionsForRefund } from "@/lib/partner/commission-service";
import type { PurchaseRecord } from "@/lib/purchase-schema";
import { getStripe } from "@/lib/stripe";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type Stripe from "stripe";

export class PurchaseNotReadyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PurchaseNotReadyError";
  }
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

export async function findPurchaseIdByPaymentIntent(
  paymentIntentId: string | null
): Promise<string | null> {
  if (!paymentIntentId) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("purchases")
    .select("id")
    .eq("stripe_payment_intent_id", paymentIntentId)
    .maybeSingle();
  if (error) {
    throw new Error(`Failed to look up purchase by payment intent: ${error.message}`);
  }
  return (data?.id as string | undefined) ?? null;
}

async function paidCheckoutSessionExists(paymentIntentId: string): Promise<boolean> {
  const sessions = await getStripe().checkout.sessions.list({
    payment_intent: paymentIntentId,
    limit: 1,
  });
  return sessions.data.some(
    (session) =>
      session.status === "complete" &&
      (session.payment_status === "paid" || session.payment_status === "no_payment_required")
  );
}

async function resolvePurchaseIdForAdjustment(
  paymentIntentId: string | null,
  eventLabel: string,
  objectId: string
): Promise<string | null> {
  const purchaseId = await findPurchaseIdByPaymentIntent(paymentIntentId);
  if (purchaseId) return purchaseId;

  if (paymentIntentId && (await paidCheckoutSessionExists(paymentIntentId))) {
    throw new PurchaseNotReadyError(
      `${eventLabel}: purchase not ready for payment intent ${paymentIntentId}`
    );
  }

  console.info(`[stripe/webhook] ${eventLabel}: no matching purchase`, objectId);
  return null;
}

/**
 * Reverses partner commissions for every succeeded refund on the charge. Each refund id is
 * passed to reverseCommissionsForRefund, which records processed ids, so Stripe retries and
 * duplicate deliveries do not compound reversals.
 */
export async function handleChargeRefunded(charge: Stripe.Charge): Promise<void> {
  const purchaseId = await resolvePurchaseIdForAdjustment(
    idOf(charge.payment_intent),
    "charge.refunded",
    charge.id
  );
  if (!purchaseId) return;

  const refunds = await getStripe().refunds.list({ charge: charge.id, limit: 100 });
  for (const refund of refunds.data) {
    if (refund.status !== "succeeded" || refund.amount <= 0) continue;
    await reverseCommissionsForRefund(purchaseId, refund.amount, { refundId: refund.id });
  }
}

export async function handleDisputeCreated(dispute: Stripe.Dispute): Promise<void> {
  let paymentIntentId = idOf(dispute.payment_intent);
  if (!paymentIntentId) {
    const chargeId = idOf(dispute.charge);
    if (chargeId) {
      const charge = await getStripe().charges.retrieve(chargeId);
      paymentIntentId = idOf(charge.payment_intent);
    }
  }

  const purchaseId = await resolvePurchaseIdForAdjustment(
    paymentIntentId,
    "charge.dispute.created",
    dispute.id
  );
  if (!purchaseId) return;

  await holdCommissionsForDispute(purchaseId, {
    disputeId: dispute.id,
    amountCents: dispute.amount,
    reason: dispute.reason,
  });
}

/**
 * Applies refunds or disputes that landed before checkout.session.completed created the purchase.
 * Safe to call after commission accrual; refund and dispute handlers are idempotent.
 */
export async function reconcilePurchaseAdjustments(
  purchase: PurchaseRecord
): Promise<{ refundsApplied: number; disputesApplied: number }> {
  const paymentIntentId = purchase.stripePaymentIntentId;
  if (!paymentIntentId) {
    return { refundsApplied: 0, disputesApplied: 0 };
  }

  const stripe = getStripe();
  const charges = await stripe.charges.list({ payment_intent: paymentIntentId, limit: 20 });
  let refundsApplied = 0;
  let disputesApplied = 0;

  for (const charge of charges.data) {
    if ((charge.amount_refunded ?? 0) > 0 || charge.refunded) {
      await handleChargeRefunded(charge);
      refundsApplied += 1;
    }
    if (charge.disputed) {
      const disputes = await stripe.disputes.list({ charge: charge.id, limit: 20 });
      for (const dispute of disputes.data) {
        await handleDisputeCreated(dispute);
        disputesApplied += 1;
      }
    }
  }

  return { refundsApplied, disputesApplied };
}
