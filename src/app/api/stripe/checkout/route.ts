import { apiError, apiSuccess } from "@/lib/api-response";
import {
  ATTR_COOKIE,
  parseAttributionCookie,
  readCookieFromHeader,
  sanitizeReferralCode,
  sanitizeVisitorKey,
} from "@/lib/partner/attribution";
import { evaluatePartnerAttributedCheckoutGate } from "@/lib/partner/partner-payment-gate";
import { CREATOR_DEVELOPMENT_PLAN_PRODUCT } from "@/lib/stripe-product";
import { getCreatorDevelopmentPlanStripePriceId } from "@/lib/stripe-product-server";
import { getCurrentUser } from "@/lib/auth/require-user";
import { userHasPaidDashboardAccess } from "@/lib/auth/require-paid-access";
import { getCompletedPurchasesByEmail } from "@/lib/purchase-repository";
import { getSiteUrl, getStripe } from "@/lib/stripe";
import { ROUTES } from "@/lib/constants";

type CheckoutRequestBody = {
  assessmentId?: string;
  customerEmail?: string;
  partnerReferralCode?: string;
  attributionVisitorKey?: string;
};

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as CheckoutRequestBody;
    const assessmentId =
      typeof body.assessmentId === "string" && body.assessmentId.length > 0
        ? body.assessmentId
        : undefined;
    const customerEmail =
      typeof body.customerEmail === "string" && body.customerEmail.includes("@")
        ? body.customerEmail
        : undefined;

    const currentUser = await getCurrentUser();
    if (currentUser && (await userHasPaidDashboardAccess(currentUser.id))) {
      return apiError(
        "You already have access to this plan. Open your dashboard to continue.",
        409
      );
    }
    if (customerEmail) {
      const existingPurchases = await getCompletedPurchasesByEmail(customerEmail);
      if (existingPurchases.length > 0) {
        return apiError(
          "This email already has a completed purchase. Sign in to open your dashboard.",
          409
        );
      }
    }

    const attributionCookie = parseAttributionCookie(
      readCookieFromHeader(request.headers.get("cookie"), ATTR_COOKIE)
    );
    const partnerReferralCode =
      sanitizeReferralCode(body.partnerReferralCode) ?? attributionCookie?.partnerCode ?? null;
    const attributionVisitorKey =
      sanitizeVisitorKey(body.attributionVisitorKey) ?? attributionCookie?.visitorKey ?? null;

    const hasAttribution = Boolean(partnerReferralCode || attributionVisitorKey);
    const gate = evaluatePartnerAttributedCheckoutGate({
      hasAttribution,
      partnerReferralCode,
      attributionVisitorKey,
    });

    if (gate.blocked) {
      console.warn("[stripe/checkout] Partner-attributed checkout blocked:", {
        reason: gate.reason,
        stripeMode: gate.stripeMode,
      });
      return apiError(gate.clientMessage ?? "Checkout unavailable.", gate.httpStatus);
    }

    const stripe = getStripe();
    const siteUrl = getSiteUrl().replace(/\/$/, "");

    const metadata: Record<string, string> = {
      productSlug: CREATOR_DEVELOPMENT_PLAN_PRODUCT.slug,
    };

    if (assessmentId) {
      metadata.assessmentId = assessmentId;
    }

    // Only attach partner metadata when attributed checkout is allowed under current flags.
    if (hasAttribution) {
      if (partnerReferralCode) {
        metadata.partnerReferralCode = partnerReferralCode;
      }
      if (attributionVisitorKey) {
        metadata.attributionVisitorKey = attributionVisitorKey;
      }
      metadata.partnerAttributedCheckout = "1";
      metadata.partnerStripeMode = gate.stripeMode;
    }

    const priceId = getCreatorDevelopmentPlanStripePriceId();

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      ...(customerEmail ? { customer_email: customerEmail } : {}),
      metadata,
      success_url: `${siteUrl}${ROUTES.creatorDevelopmentPlanSuccess}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}${ROUTES.creatorDevelopmentPlanCancel}`,
    });

    if (!session.url) {
      return apiError("Could not start checkout.", 500);
    }

    return apiSuccess({ url: session.url });
  } catch (error) {
    console.error("[stripe/checkout] Error:", error);
    return apiError("Could not start checkout. Please try again.", 500);
  }
}
