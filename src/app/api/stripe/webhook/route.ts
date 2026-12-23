import { provisionPurchaseAccess } from "@/lib/auth/provision-purchase-access";
import { logAuthEvent } from "@/lib/auth/auth-events";
import { notifyOwnerPurchase } from "@/lib/email/owner-notifications";
import { processDigitalProductCommission } from "@/lib/partner/commission-service";
import { resolveAssessmentForPurchase } from "@/lib/purchase-assessment";
import { saveCompletedPurchaseFromCheckoutSession } from "@/lib/purchase-repository";
import { getStripe } from "@/lib/stripe";
import {
  handleChargeRefunded,
  handleDisputeCreated,
  PurchaseNotReadyError,
  reconcilePurchaseAdjustments,
} from "@/lib/stripe-purchase-adjustments";
import type Stripe from "stripe";

export const runtime = "nodejs";

const HANDLED_EVENTS = [
  "checkout.session.completed",
  "charge.refunded",
  "charge.dispute.created",
] as const;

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
      // PurchaseNotReadyError covers refunds/disputes that arrive before purchase creation.
      if (error instanceof PurchaseNotReadyError) {
        console.info(`[stripe/webhook] ${event.type} waiting for purchase:`, error.message);
      } else {
        console.error(`[stripe/webhook] ${event.type} handler error:`, error);
      }
      return new Response("Webhook handler failed", { status: 500 });
    }
  }

  try {
    const session = event.data.object as Stripe.Checkout.Session;
    const savedPurchase = await saveCompletedPurchaseFromCheckoutSession(session);

    if (!savedPurchase) {
      console.warn("[stripe/webhook] Session ignored:", session.id);
      return new Response("Session ignored", { status: 200 });
    }

    const purchase = await resolveAssessmentForPurchase(savedPurchase);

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

    try {
      const reconciled = await reconcilePurchaseAdjustments(purchase);
      if (reconciled.refundsApplied > 0 || reconciled.disputesApplied > 0) {
        console.info("[stripe/webhook] Reconciled early purchase adjustments", {
          purchaseId: purchase.id,
          ...reconciled,
        });
      }
    } catch (reconcileError) {
      console.error("[stripe/webhook] Early refund/dispute reconciliation failed:", reconcileError);
      return new Response("Webhook handler failed", { status: 500 });
    }

    return new Response("ok", { status: 200 });
  } catch (error) {
    console.error("[stripe/webhook] Handler error:", error);
    return new Response("Webhook handler failed", { status: 500 });
  }
}
