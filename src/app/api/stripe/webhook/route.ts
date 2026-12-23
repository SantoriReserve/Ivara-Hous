import { provisionPurchaseAccess } from "@/lib/auth/provision-purchase-access";
import { logAuthEvent } from "@/lib/auth/auth-events";
import { notifyOwnerPurchase } from "@/lib/email/owner-notifications";
import { holdCommissionsForDispute } from "@/lib/partner/commission-dispute";
import {
  processDigitalProductCommission,
  reverseCommissionsForRefund,
} from "@/lib/partner/commission-service";
import { saveCompletedPurchaseFromCheckoutSession } from "@/lib/purchase-repository";
import { getStripe } from "@/lib/stripe";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type Stripe from "stripe";

export const runtime = "nodejs";

const HANDLED_EVENTS = [
  "checkout.session.completed",
  "charge.refunded",
  "charge.dispute.created",
] as const;

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

async function findPurchaseIdByPaymentIntent(paymentIntentId: string | null): Promise<string | null> {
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

/**
 * Reverses partner commissions for every succeeded refund on the charge. Each refund id is
 * passed to reverseCommissionsForRefund, which records processed ids, so Stripe retries and
 * duplicate deliveries do not compound reversals.
 */
async function handleChargeRefunded(charge: Stripe.Charge): Promise<void> {
  const purchaseId = await findPurchaseIdByPaymentIntent(idOf(charge.payment_intent));
  if (!purchaseId) {
    console.info("[stripe/webhook] charge.refunded: no matching purchase", charge.id);
    return;
  }

  const refunds = await getStripe().refunds.list({ charge: charge.id, limit: 100 });
  for (const refund of refunds.data) {
    if (refund.status !== "succeeded" || refund.amount <= 0) continue;
    await reverseCommissionsForRefund(purchaseId, refund.amount, { refundId: refund.id });
  }
}

async function handleDisputeCreated(dispute: Stripe.Dispute): Promise<void> {
  let paymentIntentId = idOf(dispute.payment_intent);
  if (!paymentIntentId) {
    const chargeId = idOf(dispute.charge);
    if (chargeId) {
      const charge = await getStripe().charges.retrieve(chargeId);
      paymentIntentId = idOf(charge.payment_intent);
    }
  }

  const purchaseId = await findPurchaseIdByPaymentIntent(paymentIntentId);
  if (!purchaseId) {
    console.info("[stripe/webhook] charge.dispute.created: no matching purchase", dispute.id);
    return;
  }

  await holdCommissionsForDispute(purchaseId, {
    disputeId: dispute.id,
    amountCents: dispute.amount,
    reason: dispute.reason,
  });
}

export async function POST(request: Request) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error("[stripe/webhook] STRIPE_WEBHOOK_SECRET is not configured");
    return new Response("Webhook is not configured", { status: 500 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing stripe-signature header", { status: 400 });
  }

  const body = await request.text();
  let event: Stripe.Event;

  try {
    const stripe = getStripe();
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (error) {
    console.error("[stripe/webhook] Signature verification failed:", error);
    return new Response("Invalid signature", { status: 400 });
  }

  if (!HANDLED_EVENTS.includes(event.type as (typeof HANDLED_EVENTS)[number])) {
    return new Response("Event ignored", { status: 200 });
  }

  if (event.type === "charge.refunded" || event.type === "charge.dispute.created") {
    try {
      if (event.type === "charge.refunded") {
        await handleChargeRefunded(event.data.object as Stripe.Charge);
      } else {
        await handleDisputeCreated(event.data.object as Stripe.Dispute);
      }
      return new Response("ok", { status: 200 });
    } catch (error) {
      // Non-2xx so Stripe retries; both handlers are idempotent.
      console.error(`[stripe/webhook] ${event.type} handler error:`, error);
      return new Response("Webhook handler failed", { status: 500 });
    }
  }

  try {
    const session = event.data.object as Stripe.Checkout.Session;
    const purchase = await saveCompletedPurchaseFromCheckoutSession(session);

    if (!purchase) {
      console.warn("[stripe/webhook] Session ignored:", session.id);
      return new Response("Session ignored", { status: 200 });
    }

    try {
      const provision = await provisionPurchaseAccess(purchase, {
        webhookIdempotent: true,
      });

      if (!provision.claimed) {
        logAuthEvent("purchase.link_failed", {
          purchaseId: purchase.id,
          customerEmail: purchase.customerEmail,
          stripeEventId: event.id,
          reason: provision.reason ?? "claim_failed",
        });
      }
    } catch (provisionError) {
      console.error("[stripe/webhook] Account provisioning failed:", provisionError);
    }

    try {
      const ownerResult = await notifyOwnerPurchase(purchase);
      if (!ownerResult.sent && ownerResult.reason !== "duplicate") {
        console.warn("[stripe/webhook] Owner purchase notification skipped:", ownerResult.reason);
      }
    } catch (ownerNotificationError) {
      console.error("[stripe/webhook] Owner notification failed:", ownerNotificationError);
    }

    try {
      const taxCents = session.total_details?.amount_tax ?? 0;
      const commission = await processDigitalProductCommission(purchase, {
        metadata: session.metadata,
        baseAmountCents: Math.max(0, (session.amount_total ?? purchase.amountCents) - taxCents),
      });
      if (commission.status === "skipped" && commission.reason !== "no_attribution") {
        console.info("[stripe/webhook] Partner commission skipped:", commission.reason);
      }
    } catch (commissionError) {
      console.error("[stripe/webhook] Partner commission processing failed:", commissionError);
    }

    return new Response("ok", { status: 200 });
  } catch (error) {
    console.error("[stripe/webhook] Handler error:", error);
    return new Response("Webhook handler failed", { status: 500 });
  }
}
