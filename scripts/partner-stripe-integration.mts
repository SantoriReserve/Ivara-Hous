/**
 * Payment-provider integration test for partner referral checkout.
 * Uses Stripe test mode, the local app webhook, and Resend delivery to
 * PARTNER_TEST_CUSTOMER_EMAIL. This is not a synthetic ledger insert.
 *
 * Stripe test success does not authorize live partner-attributed charges,
 * commission accrual, or payouts.
 *
 *   npx tsx scripts/partner-stripe-integration.mts
 *
 * Loads `.env.test.local` only. Refuses production Supabase project
 * `plwxhpfanbfoomqswhir`.
 *
 * Leaves the isolated verification customer and purchase in place so the
 * inbox owner can open the delivery email and confirm dashboard access.
 */
import { createClient } from "@supabase/supabase-js";
import { spawn, type ChildProcess } from "child_process";
import { randomBytes } from "crypto";
import { existsSync, readFileSync } from "fs";
import { chromium, type Page } from "playwright";
import Stripe from "stripe";
import { requireIsolatedPartnerPurchaseEnv } from "./partner-isolated-env.mts";

const PORT = 3010;
const BASE = `http://127.0.0.1:${PORT}`;
const LISTENER_PID_FILE = "/tmp/ivara-stripe-listen-3010.pid";

type Step = { name: string; status: "pass" | "fail"; detail: string };
const steps: Step[] = [];

function record(name: string, ok: boolean, detail: string) {
  steps.push({ name, status: ok ? "pass" : "fail", detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
}

function fail(message: string): never {
  console.error("FAIL:", message);
  process.exit(1);
}

function stamp(): string {
  return `${Date.now()}-${randomBytes(3).toString("hex")}`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url: string, timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, { redirect: "manual" });
      if (response.status > 0) return;
    } catch {
      // still starting
    }
    await sleep(500);
  }
  fail(`Local app did not start at ${url}`);
}

function pauseStripeListener(): number | null {
  if (!existsSync(LISTENER_PID_FILE)) return null;
  const pid = Number(readFileSync(LISTENER_PID_FILE, "utf8").trim());
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, "SIGSTOP");
    console.log("stripe_listener_paused", pid);
    return pid;
  } catch {
    return null;
  }
}

function resumeStripeListener(pid: number | null) {
  if (!pid) return;
  try {
    process.kill(pid, "SIGCONT");
    console.log("stripe_listener_resumed", pid);
  } catch {
    console.log("stripe_listener_resume_failed", pid);
  }
}

async function payCheckout(page: Page, checkoutUrl: string, email: string, card: string) {
  await page.goto(checkoutUrl, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);

  const currencyFrame = page
    .frameLocator('iframe[src*="elements-inner-currency-selector"]')
    .first();
  const usd = currencyFrame.getByText("$150.00").first();
  if (await usd.count()) await usd.click();

  const cardFrame = page
    .frameLocator('iframe[src*="elements-inner-habanero"], iframe[src*="elements-inner-payment"]')
    .first();
  const number = cardFrame.locator('input[name="number"], input[autocomplete="cc-number"]');
  await number.waitFor({ timeout: 30_000 });
  void email;
  await number.fill(card);
  await cardFrame.locator('input[name="expiry"], input[autocomplete="cc-exp"]').fill("1234");
  await cardFrame.locator('input[name="cvc"], input[autocomplete="cc-csc"]').fill("123");
  const frameName = cardFrame.locator('input[name="name"], input[autocomplete="cc-name"]');
  if (await frameName.count()) await frameName.fill("Ivara Test Customer");

  const pay = cardFrame.getByRole("button", { name: /^pay$/i });
  await pay.click();
  await page.waitForURL(/success|session_id=/, { timeout: 90_000 });
  const sessionId = new URL(page.url()).searchParams.get("session_id");
  if (!sessionId) throw new Error("Checkout success URL did not include session_id");
  return sessionId;
}

async function postSignedWebhook(stripe: Stripe, event: Record<string, unknown>) {
  const payload = JSON.stringify(event);
  const signature = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: process.env.STRIPE_WEBHOOK_SECRET!,
  });
  const response = await fetch(`${BASE}/api/stripe/webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": signature,
    },
    body: payload,
  });
  return { status: response.status, body: await response.text() };
}

async function waitForPaidSession(stripe: Stripe, sessionId: string) {
  for (let i = 0; i < 20; i += 1) {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.status === "complete" && session.payment_status === "paid") return session;
    await sleep(1000);
  }
  throw new Error("Paid Checkout Session not found");
}

async function createCheckout(cookie: string, customerEmail: string, referralCode: string) {
  const checkout = await fetch(`${BASE}/api/stripe/checkout`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie,
    },
    body: JSON.stringify({
      customerEmail,
      partnerReferralCode: referralCode,
    }),
  });
  const checkoutJson = (await checkout.json()) as { url?: string; data?: { url?: string } };
  const checkoutUrl = checkoutJson.data?.url ?? checkoutJson.url;
  if (!checkout.ok || !checkoutUrl) {
    throw new Error(`Checkout HTTP ${checkout.status}`);
  }
  return checkoutUrl;
}

async function payAndRetrieveSession(
  stripe: Stripe,
  checkoutUrl: string,
  customerEmail: string,
  card: string
) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const sessionId = await payCheckout(page, checkoutUrl, customerEmail, card);
  await browser.close();
  return waitForPaidSession(stripe, sessionId);
}

async function main() {
  requireIsolatedPartnerPurchaseEnv();
  process.env.NEXT_PUBLIC_SITE_URL = BASE;
  process.env.PARTNER_DIGITAL_COMMISSIONS_ENABLED = "true";
  process.env.PARTNER_SPONSOR_COMMISSIONS_ENABLED = "true";
  process.env.PARTNER_ATTRIBUTED_TEST_PAYMENTS_ENABLED = "true";
  process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED = "false";
  process.env.PARTNER_PAYOUTS_ENABLED = "false";
  process.env.PARTNER_PUBLIC_ENROLLMENT_ENABLED = "true";
  process.env.PARTNER_INVITATION_REQUIRED = "false";

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
  const customerEmail = process.env.PARTNER_TEST_CUSTOMER_EMAIL!.trim().toLowerCase();
  if (customerEmail !== "info@ivarahous.com") {
    fail("refusing unexpected test inbox");
  }
  const tag = stamp();
  const password = `St-${randomBytes(18).toString("base64url")}`;
  const customerPassword = `Cu-${randomBytes(12).toString("base64url")}9a`;
  const partnerUserIds: string[] = [];
  const partnerIds: string[] = [];
  const extraPurchaseIds: string[] = [];
  let verificationPurchaseId: string | null = null;
  let verificationUserId: string | null = null;
  let server: ChildProcess | null = null;
  const listenerPid = pauseStripeListener();

  const {
    acceptAgreements,
    createPartnerFromInvitation,
    markKnowledgeCheckPassed,
    setPartnerUsername,
    setSalesEligible,
    listPartnerLinks,
  } = await import("../src/lib/partner/partner-repository.ts");
  const { userHasPaidDashboardAccess } = await import("../src/lib/auth/require-paid-access.ts");
  const { sendPasswordSetupEmail } = await import("../src/lib/auth/send-password-setup-email.ts");

  async function createReadyPartner(label: string, sponsorPartnerId?: string | null) {
    const email = `partner-st-${label}-${tag}@example.com`;
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { source: "partner_stripe_integration", tag },
    });
    if (created.error || !created.data.user) {
      throw new Error(created.error?.message ?? "createUser failed");
    }
    partnerUserIds.push(created.data.user.id);
    let partner = await createPartnerFromInvitation({
      userId: created.data.user.id,
      email,
      fullName: `Stripe ${label}`,
      sponsorPartnerId: sponsorPartnerId ?? null,
      isTestAccount: true,
    });
    await markKnowledgeCheckPassed(partner.id);
    await acceptAgreements(partner.id, { terms: true, privacy: true, marketingRules: true });
    partner = await setSalesEligible(partner.id, true);
    partner = await setPartnerUsername(partner.id, `st-${label}-${tag.slice(-6)}`.slice(0, 24));
    partnerIds.push(partner.id);
    return partner;
  }

  async function deletePurchaseGraph(purchaseId: string) {
    await admin.from("partner_ledger_entries").delete().eq("purchase_id", purchaseId);
    await admin.from("partner_commission_allocations").delete().eq("purchase_id", purchaseId);
    await admin.from("partner_attributions").delete().eq("purchase_id", purchaseId);
    await admin.from("email_deliveries").delete().eq("purchase_id", purchaseId);
    await admin.from("purchases").delete().eq("id", purchaseId);
  }

  async function cleanupExtras() {
    for (const id of extraPurchaseIds) {
      await deletePurchaseGraph(id);
    }
    if (server && !server.killed) server.kill("SIGTERM");
    resumeStripeListener(listenerPid);
  }

  try {
    const l2 = await createReadyPartner("l2");
    const l1 = await createReadyPartner("l1", l2.id);
    const seller = await createReadyPartner("seller", l1.id);
    const links = await listPartnerLinks(seller.id);
    const productLink = links.find((link) => link.linkType === "product_purchase" && link.isActive);
    if (!productLink) throw new Error("seller product link missing");

    const alreadyRunning = await fetch(`${BASE}/login`, { redirect: "manual" })
      .then((response) => response.status > 0)
      .catch(() => false);
    if (!alreadyRunning) {
      server = spawn("npx", ["next", "dev", "-p", String(PORT), "-H", "127.0.0.1"], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NEXT_PUBLIC_SITE_URL: BASE,
          PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED: "false",
          PARTNER_PAYOUTS_ENABLED: "false",
          PARTNER_ATTRIBUTED_TEST_PAYMENTS_ENABLED: "true",
        },
        stdio: "ignore",
      });
    }
    await waitForServer(`${BASE}/login`);

    const referral = await fetch(`${BASE}/r/${productLink.code}`, { redirect: "manual" });
    const cookie = referral.headers.get("set-cookie") ?? "";
    record(
      "partner referral click",
      referral.status >= 300 && referral.status < 400 && cookie.includes("ih_partner_ref"),
      `Referral route status ${referral.status}.`
    );

    const checkoutUrl = await createCheckout(cookie, customerEmail, seller.referralCode ?? "");
    record("stripe test checkout session", true, "Stripe test Checkout Session created.");

    const paidSession = await payAndRetrieveSession(
      stripe,
      checkoutUrl,
      customerEmail,
      "4242424242424242"
    );
    record(
      "stripe test payment",
      paidSession.payment_status === "paid" && paidSession.status === "complete",
      `Checkout Session ${paidSession.id} payment_status=${paidSession.payment_status}.`
    );

    const completedEvent = {
      id: `evt_test_checkout_${tag}`,
      object: "event",
      type: "checkout.session.completed",
      data: { object: paidSession },
    };
    const firstWebhook = await postSignedWebhook(stripe, completedEvent);
    const secondWebhook = await postSignedWebhook(stripe, completedEvent);
    record("checkout webhook", firstWebhook.status === 200, `First delivery HTTP ${firstWebhook.status}.`);
    record(
      "duplicate checkout webhook",
      secondWebhook.status === 200,
      `Retry delivery HTTP ${secondWebhook.status}.`
    );

    const { data: purchase } = await admin
      .from("purchases")
      .select("*")
      .eq("stripe_checkout_session_id", paidSession.id)
      .maybeSingle();
    verificationPurchaseId = (purchase?.id as string | undefined) ?? null;
    record(
      "purchase row",
      Boolean(verificationPurchaseId),
      verificationPurchaseId ? "Purchase saved from Stripe session." : "No purchase row."
    );

    const entitled = purchase?.user_id
      ? await userHasPaidDashboardAccess(purchase.user_id as string)
      : false;
    verificationUserId = (purchase?.user_id as string | undefined) ?? null;
    record(
      "customer product access",
      Boolean(verificationUserId) && entitled,
      entitled ? "Paid dashboard access is present for the claimed customer." : "Customer access missing."
    );

    const { data: accessEmail } = await admin
      .from("email_deliveries")
      .select("id, status, recipient_email, email_type, resend_id")
      .eq("purchase_id", verificationPurchaseId ?? "")
      .eq("email_type", "account_access_setup")
      .eq("status", "sent")
      .limit(5);
    const emailed = (accessEmail ?? []).some(
      (row) => String(row.recipient_email ?? "").toLowerCase() === customerEmail
    );
    record(
      "delivery email to authorized inbox",
      emailed,
      emailed
        ? "Resend accepted the account-access email for the authorized test inbox."
        : "No accepted delivery record found for the authorized test inbox."
    );

    const { data: allocs } = await admin
      .from("partner_commission_allocations")
      .select("partner_id, role, amount_cents, status")
      .eq("purchase_id", verificationPurchaseId ?? "");
    const byRole = Object.fromEntries((allocs ?? []).map((row) => [row.role, row]));
    const ledgerOk =
      byRole.direct?.amount_cents === 4500 &&
      byRole.sponsor_l1?.amount_cents === 750 &&
      byRole.sponsor_l2?.amount_cents === 300 &&
      byRole.direct?.partner_id === seller.id &&
      byRole.sponsor_l1?.partner_id === l1.id &&
      byRole.sponsor_l2?.partner_id === l2.id &&
      (allocs ?? []).length === 3;
    record("direct and two-level sponsor ledger", ledgerOk, `rows=${allocs?.length ?? 0}`);

    if (!verificationUserId) throw new Error("verification customer missing");

    const setupLink = await admin.auth.admin.generateLink({
      type: "recovery",
      email: customerEmail,
      options: {
        redirectTo: `${BASE}/auth/callback?next=${encodeURIComponent("/login/reset-password")}`,
      },
    });
    const actionLink = setupLink.data.properties?.action_link;
    if (setupLink.error || !actionLink) {
      throw new Error(setupLink.error?.message ?? "Could not generate account setup link");
    }

    const setupBrowser = await chromium.launch({ headless: true });
    const setupPage = await setupBrowser.newPage();
    await setupPage.goto(actionLink, { waitUntil: "domcontentloaded" });
    await setupPage.waitForURL(/\/login\/reset-password/, { timeout: 30_000 });
    const passwordField = setupPage.locator('input[name="password"]');
    await passwordField.waitFor({ timeout: 20_000 });
    await passwordField.fill(customerPassword);
    await setupPage.locator('input[name="confirmPassword"]').fill(customerPassword);
    await setupPage.getByRole("button", { name: /save new password/i }).click();
    await setupPage.waitForURL(/\/login\?reset=success/, { timeout: 30_000 });
    record(
      "account setup",
      /\/login\?reset=success/.test(setupPage.url()),
      "Password setup completed from the recovery flow."
    );

    await setupPage.goto(`${BASE}/login?next=/dashboard`, { waitUntil: "domcontentloaded" });
    await setupPage.locator('input[name="email"]').fill(customerEmail);
    await setupPage.locator('input[name="password"]').fill(customerPassword);
    await setupPage.getByRole("button", { name: /^sign in$/i }).click();
    await setupPage.waitForURL(/dashboard/, { timeout: 30_000 });
    const dashboardHeading = setupPage.getByRole("heading", {
      name: /your creator development dashboard/i,
    });
    await dashboardHeading.waitFor({ timeout: 20_000 });
    record(
      "paid product dashboard",
      setupPage.url().includes("/dashboard") && (await dashboardHeading.count()) > 0,
      `Dashboard URL ${setupPage.url()}.`
    );
    await setupBrowser.close();

    const resent = await sendPasswordSetupEmail({
      email: customerEmail,
      fullName: "Ivara Test Customer",
      userId: verificationUserId,
      purchaseId: verificationPurchaseId ?? undefined,
      purpose: "setup",
      ignoreRateLimit: true,
    });
    record(
      "fresh delivery email left for inbox verification",
      resent.sent,
      resent.sent
        ? "A new account-access email was accepted for the authorized inbox."
        : `Could not resend account-access email: ${"reason" in resent ? resent.reason : "unknown"}`
    );

    const paymentIntentId =
      typeof paidSession.payment_intent === "string"
        ? paidSession.payment_intent
        : paidSession.payment_intent?.id;
    if (!paymentIntentId) throw new Error("missing payment intent");

    const refundCheckoutUrl = await createCheckout(cookie, customerEmail, seller.referralCode ?? "");
    const refundSession = await payAndRetrieveSession(
      stripe,
      refundCheckoutUrl,
      customerEmail,
      "4242424242424242"
    );
    const refundPaymentIntentId =
      typeof refundSession.payment_intent === "string"
        ? refundSession.payment_intent
        : refundSession.payment_intent?.id;
    if (!refundPaymentIntentId) throw new Error("missing refund payment intent");
    const { data: refundPurchaseBefore } = await admin
      .from("purchases")
      .select("id")
      .eq("stripe_checkout_session_id", refundSession.id)
      .maybeSingle();
    record(
      "early refund purchase absent",
      !refundPurchaseBefore?.id,
      refundPurchaseBefore?.id
        ? "Purchase already existed before the early refund event."
        : "Purchase row was still absent before the early refund event."
    );
    const refund = await stripe.refunds.create({ payment_intent: refundPaymentIntentId });
    const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
    const charge = await stripe.charges.retrieve(chargeId!, { expand: ["refunds"] });
    const earlyRefund = await postSignedWebhook(stripe, {
      id: `evt_test_early_refund_${tag}`,
      object: "event",
      type: "charge.refunded",
      data: { object: charge },
    });
    record(
      "early refund asks for retry",
      earlyRefund.status === 500,
      `Early refund webhook HTTP ${earlyRefund.status}.`
    );
    const refundCheckoutWebhook = await postSignedWebhook(stripe, {
      id: `evt_test_early_refund_checkout_${tag}`,
      object: "event",
      type: "checkout.session.completed",
      data: { object: refundSession },
    });
    const { data: refundPurchase } = await admin
      .from("purchases")
      .select("id")
      .eq("stripe_checkout_session_id", refundSession.id)
      .maybeSingle();
    if (refundPurchase?.id) extraPurchaseIds.push(refundPurchase.id as string);
    const { data: reversed } = await admin
      .from("partner_commission_allocations")
      .select("status, amount_cents")
      .eq("purchase_id", refundPurchase?.id ?? "");
    const refundRecovered =
      refundCheckoutWebhook.status === 200 &&
      (reversed ?? []).length === 3 &&
      (reversed ?? []).every((row) => row.status === "reversed");
    record(
      "early refund recovered after purchase creation",
      refundRecovered,
      `Checkout HTTP ${refundCheckoutWebhook.status}; statuses=${JSON.stringify((reversed ?? []).map((row) => row.status))}`
    );
    const refundRetry = await postSignedWebhook(stripe, {
      id: `evt_test_early_refund_retry_${tag}`,
      object: "event",
      type: "charge.refunded",
      data: { object: charge },
    });
    const { data: reversedAfterRetry } = await admin
      .from("partner_commission_allocations")
      .select("status")
      .eq("purchase_id", refundPurchase?.id ?? "");
    record(
      "duplicate refund webhook",
      refundRetry.status === 200 && (reversedAfterRetry ?? []).every((row) => row.status === "reversed"),
      `Refund retry HTTP ${refundRetry.status}.`
    );

    const disputeCheckoutUrl = await createCheckout(cookie, customerEmail, seller.referralCode ?? "");
    const disputeSession = await payAndRetrieveSession(
      stripe,
      disputeCheckoutUrl,
      customerEmail,
      "4000000000000259"
    );
    let dispute = null as Stripe.Dispute | null;
    for (let i = 0; i < 20 && !dispute; i += 1) {
      const listed = await stripe.disputes.list({ limit: 10 });
      dispute =
        listed.data.find((row) => row.payment_intent === disputeSession.payment_intent) ?? null;
      if (!dispute) await sleep(1500);
    }
    if (!dispute) {
      record("early dispute recovered after purchase creation", false, "Stripe test dispute was not created in time.");
    } else {
      const { data: disputePurchaseBefore } = await admin
        .from("purchases")
        .select("id")
        .eq("stripe_checkout_session_id", disputeSession.id)
        .maybeSingle();
      record(
        "early dispute purchase absent",
        !disputePurchaseBefore?.id,
        disputePurchaseBefore?.id
          ? "Purchase already existed before the early dispute event."
          : "Purchase row was still absent before the early dispute event."
      );
      const earlyDispute = await postSignedWebhook(stripe, {
        id: `evt_test_early_dispute_${tag}`,
        object: "event",
        type: "charge.dispute.created",
        data: { object: dispute },
      });
      record(
        "early dispute asks for retry",
        earlyDispute.status === 500,
        `Early dispute webhook HTTP ${earlyDispute.status}.`
      );
      const disputeCheckoutWebhook = await postSignedWebhook(stripe, {
        id: `evt_test_dispute_checkout_${tag}`,
        object: "event",
        type: "checkout.session.completed",
        data: { object: disputeSession },
      });
      const { data: disputePurchase } = await admin
        .from("purchases")
        .select("id")
        .eq("stripe_checkout_session_id", disputeSession.id)
        .maybeSingle();
      if (disputePurchase?.id) extraPurchaseIds.push(disputePurchase.id as string);
      const { data: held } = await admin
        .from("partner_commission_allocations")
        .select("status")
        .eq("purchase_id", disputePurchase?.id ?? "");
      record(
        "early dispute recovered after purchase creation",
        disputeCheckoutWebhook.status === 200 &&
          (held ?? []).length === 3 &&
          (held ?? []).every((row) => row.status === "disputed"),
        `Checkout HTTP ${disputeCheckoutWebhook.status}; statuses=${JSON.stringify((held ?? []).map((row) => row.status))}`
      );
      const disputeRetry = await postSignedWebhook(stripe, {
        id: `evt_test_dispute_retry_${tag}`,
        object: "event",
        type: "charge.dispute.created",
        data: { object: dispute },
      });
      record("duplicate dispute webhook", disputeRetry.status === 200, `Dispute retry HTTP ${disputeRetry.status}.`);
    }

    const { data: keptPurchase } = await admin
      .from("purchases")
      .select("id, user_id, customer_email, status")
      .eq("id", verificationPurchaseId ?? "")
      .maybeSingle();
    const { data: keptUser } = verificationUserId
      ? await admin.auth.admin.getUserById(verificationUserId)
      : { data: { user: null } };
    record(
      "verification customer and purchase kept",
      Boolean(keptPurchase?.id) &&
        keptPurchase?.status === "completed" &&
        String(keptPurchase?.customer_email ?? "").toLowerCase() === customerEmail &&
        Boolean(keptUser.user?.id),
      "Isolated verification customer and purchase remain available."
    );
  } finally {
    await cleanupExtras();
  }

  if (steps.some((step) => step.status === "fail")) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  resumeStripeListener(
    existsSync(LISTENER_PID_FILE) ? Number(readFileSync(LISTENER_PID_FILE, "utf8").trim()) : null
  );
  process.exit(1);
});
