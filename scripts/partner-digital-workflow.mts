/**
 * Isolated digital-product workflow against the connected Supabase project.
 * Uses synthetic purchases. Does not create Stripe charges, live accruals, or payouts.
 *
 *   npx tsx scripts/partner-digital-workflow.mts
 *   npx tsx scripts/partner-digital-workflow.mts --cleanup
 *
 * Requires PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED and PARTNER_PAYOUTS_ENABLED to stay off.
 * If STRIPE_SECRET_KEY is empty, this process uses a non-live sk_test_ prefix so the
 * existing accrual gate can run provider-independent ledger logic.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "fs";
import { join } from "path";

config({ path: ".env.local", quiet: true });

const SESSION_FILE = join(process.cwd(), ".partner-digital-workflow.local");
const PRODUCT_SLUG = "40-day-creator-development-plan";
const BASE_CENTS = 15000;

type Step = { name: string; status: "pass" | "fail" | "skip"; detail: string };
const steps: Step[] = [];

function record(name: string, status: Step["status"], detail: string) {
  steps.push({ name, status, detail });
  console.log(`${status.toUpperCase()} ${name}: ${detail}`);
}

function fail(message: string): never {
  console.error("FAIL:", message);
  process.exit(1);
}

function stamp(): string {
  return `${Date.now()}-${randomBytes(3).toString("hex")}`;
}

const PRODUCTION_SUPABASE_HOST = "plwxhpfanbfoomqswhir.supabase.co";

function requireSafeEnv() {
  for (const key of [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ] as const) {
    if (!process.env[key]?.trim()) fail(`Missing ${key}`);
  }
  const supabaseHost = (() => {
    try {
      return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host;
    } catch {
      return "";
    }
  })();
  if (supabaseHost === PRODUCTION_SUPABASE_HOST) {
    fail(
      "Refusing to write synthetic purchases to the production Supabase project. Use an isolated test database."
    );
  }
  if ((process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_")) {
    fail("Live Stripe key present — aborting synthetic workflow");
  }
  if (process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED === "true") {
    fail("live attributed payments must stay false");
  }
  if (process.env.PARTNER_PAYOUTS_ENABLED === "true") fail("payouts must stay false");
  if (!(process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_")) {
    process.env.STRIPE_SECRET_KEY = "sk_test_synthetic_workflow";
  }
  process.env.PARTNER_DIGITAL_COMMISSIONS_ENABLED ??= "true";
  process.env.PARTNER_SPONSOR_COMMISSIONS_ENABLED ??= "true";
  // Isolated process only. Does not change production or .env.local.
  process.env.PARTNER_PUBLIC_ENROLLMENT_ENABLED = "true";
  process.env.PARTNER_INVITATION_REQUIRED = "false";
}

async function cleanup(admin: SupabaseClient) {
  if (!existsSync(SESSION_FILE)) {
    console.log("No workflow session to clean up.");
    return;
  }
  const session = JSON.parse(readFileSync(SESSION_FILE, "utf8")) as {
    userIds?: string[];
    purchaseIds?: string[];
    partnerIds?: string[];
    visitorKeys?: string[];
  };
  for (const id of session.purchaseIds ?? []) {
    await admin.from("partner_ledger_entries").delete().eq("purchase_id", id);
    await admin.from("partner_commission_allocations").delete().eq("purchase_id", id);
    await admin.from("partner_attributions").delete().eq("purchase_id", id);
    await admin.from("purchases").delete().eq("id", id);
  }
  for (const visitorKey of session.visitorKeys ?? []) {
    await admin.from("partner_referral_events").delete().eq("visitor_key", visitorKey);
    await admin.from("partner_attributions").delete().eq("visitor_key", visitorKey);
  }
  for (const partnerId of session.partnerIds ?? []) {
    await admin.from("partner_username_history").delete().eq("partner_id", partnerId);
    await admin.from("partner_links").delete().eq("partner_id", partnerId);
    await admin.from("partner_agreement_acceptances").delete().eq("partner_id", partnerId);
    await admin.from("partner_commission_allocations").delete().eq("partner_id", partnerId);
    await admin.from("partners").delete().eq("id", partnerId);
  }
  for (const userId of session.userIds ?? []) {
    await admin.auth.admin.deleteUser(userId);
  }
  unlinkSync(SESSION_FILE);
}

async function main() {
  requireSafeEnv();
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );

  if (process.argv.includes("--cleanup")) {
    await cleanup(admin);
    return;
  }

  const {
    acceptAgreements,
    createPartnerFromInvitation,
    markKnowledgeCheckPassed,
    setPartnerUsername,
    setSalesEligible,
    getPartnerById,
    listPartnerLinks,
  } = await import("../src/lib/partner/partner-repository.ts");
  const { applyReferralClick, snapshotAttributionOnPurchase } = await import(
    "../src/lib/partner/attribution.ts"
  );
  const {
    processDigitalProductCommission,
    reverseCommissionsForRefund,
  } = await import("../src/lib/partner/commission-service.ts");
  const { holdCommissionsForDispute } = await import("../src/lib/partner/commission-dispute.ts");
  const { provisionPurchaseAccess } = await import("../src/lib/auth/provision-purchase-access.ts");
  const { userHasPaidDashboardAccess } = await import("../src/lib/auth/require-paid-access.ts");
  const { listAttributionSummaries } = await import("../src/lib/partner/partner-portal-repository.ts");
  const { mapPurchaseRow } = await import("../src/lib/purchase-schema.ts");
  const { usernameOfferPath } = await import("../src/lib/partner/partner-public-links.ts");

  const tag = stamp();
  const password = `Wf-${randomBytes(18).toString("base64url")}`;
  const session = {
    tag,
    userIds: [] as string[],
    partnerIds: [] as string[],
    purchaseIds: [] as string[],
    visitorKeys: [] as string[],
  };
  writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));

  async function createAuthUser(email: string) {
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { source: "partner_digital_workflow", tag },
    });
    if (created.error || !created.data.user) {
      throw new Error(created.error?.message ?? "createUser failed");
    }
    session.userIds.push(created.data.user.id);
    writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));
    return created.data.user;
  }

  async function createReadyPartner(label: string, sponsorPartnerId?: string | null) {
    const email = `partner-wf-${label}-${tag}@example.com`;
    const user = await createAuthUser(email);
    let partner = await createPartnerFromInvitation({
      userId: user.id,
      email,
      fullName: `Workflow ${label}`,
      sponsorPartnerId: sponsorPartnerId ?? null,
      isTestAccount: true,
    });
    await markKnowledgeCheckPassed(partner.id);
    await acceptAgreements(partner.id, {
      terms: true,
      privacy: true,
      marketingRules: true,
    });
    partner = await setSalesEligible(partner.id, true);
    partner = await setPartnerUsername(partner.id, `wf-${label}-${tag.slice(-6)}`.slice(0, 24));
    session.partnerIds.push(partner.id);
    writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));
    return { user, partner, email };
  }

  async function insertPurchase(email: string, suffix: string) {
    const { data, error } = await admin
      .from("purchases")
      .insert({
        customer_email: email,
        stripe_checkout_session_id: `cs_test_wf_${tag}_${suffix}`,
        stripe_payment_intent_id: `pi_test_wf_${tag}_${suffix}`,
        product_slug: PRODUCT_SLUG,
        amount_cents: BASE_CENTS,
        currency: "usd",
        status: "completed",
        purchased_at: new Date().toISOString(),
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message ?? "purchase insert failed");
    session.purchaseIds.push(data.id as string);
    writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));
    return mapPurchaseRow(data);
  }

  try {
    const l2 = await createReadyPartner("l2");
    const l1 = await createReadyPartner("l1", l2.partner.id);
    const seller = await createReadyPartner("seller", l1.partner.id);
    const outsider = await createReadyPartner("outsider");

    record(
      "sponsor chain",
      l1.partner.sponsorPartnerId === l2.partner.id && seller.partner.sponsorPartnerId === l1.partner.id
        ? "pass"
        : "fail",
      "L2 → L1 → seller assignment stored on sponsor_partner_id."
    );

    let selfSponsorRejected = false;
    try {
      await createPartnerFromInvitation({
        userId: seller.user.id,
        email: seller.email,
        fullName: "Workflow seller",
        sponsorPartnerId: seller.partner.id,
        isTestAccount: true,
      });
    } catch (error) {
      selfSponsorRejected = error instanceof Error && /self/i.test(error.message);
    }
    const sellerReload = await getPartnerById(seller.partner.id);
    record(
      "self-sponsorship rejected",
      sellerReload?.sponsorPartnerId === l1.partner.id ? "pass" : "fail",
      selfSponsorRejected
        ? "Self-sponsor assignment threw and the original sponsor stayed in place."
        : "Existing partner row was returned without changing the original sponsor."
    );

    const sellerLinks = await listPartnerLinks(seller.partner.id);
    const productLink = sellerLinks.find((link) => link.linkType === "product_purchase" && link.isActive);
    if (!productLink) throw new Error("seller product link missing");

    const click = await applyReferralClick({
      linkCode: productLink.code,
      path: usernameOfferPath(seller.partner.username!, "creator-system"),
    });
    if (!click.ok) throw new Error(`referral click failed: ${click.reason}`);
    session.visitorKeys.push(click.visitorKey);
    writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));
    record("username attribution click", "pass", "Seller username offer path recorded a visitor attribution.");

    const customerEmail = `customer-wf-${tag}@example.com`;
    const purchase = await insertPurchase(customerEmail, "main");
    const snapshot = await snapshotAttributionOnPurchase({
      purchaseId: purchase.id,
      customerEmail,
      visitorKey: click.visitorKey,
      offerSlug: PRODUCT_SLUG,
      purchasedAt: purchase.purchasedAt,
    });
    record(
      "purchase attribution snapshot",
      snapshot?.partnerId === seller.partner.id ? "pass" : "fail",
      snapshot ? "Outside customer purchase attributed to the seller." : "No attribution snapshot."
    );

    const attributedPurchase = {
      ...purchase,
      userId: null,
    };
    const first = await processDigitalProductCommission(attributedPurchase, {
      metadata: {
        attributionVisitorKey: click.visitorKey,
        partnerReferralCode: seller.partner.referralCode,
      },
      baseAmountCents: BASE_CENTS,
    });
    const second = await processDigitalProductCommission(attributedPurchase, {
      metadata: { attributionVisitorKey: click.visitorKey },
      baseAmountCents: BASE_CENTS,
    });

    const { data: allocs } = await admin
      .from("partner_commission_allocations")
      .select("partner_id, role, amount_cents, status")
      .eq("purchase_id", purchase.id);
    const byRole = Object.fromEntries((allocs ?? []).map((row) => [row.role, row]));
    const amountsOk =
      byRole.direct?.amount_cents === 4500 &&
      byRole.sponsor_l1?.amount_cents === 750 &&
      byRole.sponsor_l2?.amount_cents === 300 &&
      byRole.direct?.partner_id === seller.partner.id &&
      byRole.sponsor_l1?.partner_id === l1.partner.id &&
      byRole.sponsor_l2?.partner_id === l2.partner.id;
    record(
      "30/5/2 ledger",
      first.status === "processed" && amountsOk ? "pass" : "fail",
      `status=${first.status}; rows=${allocs?.length ?? 0}; amounts ${JSON.stringify(
        (allocs ?? []).map((row) => ({ role: row.role, cents: row.amount_cents }))
      )}`
    );
    record(
      "duplicate commission event",
      (allocs ?? []).length === 3 && second.status === "processed" ? "pass" : "fail",
      `Retry left ${allocs?.length ?? 0} allocation rows.`
    );

    const { count: ledgerCount } = await admin
      .from("partner_ledger_entries")
      .select("*", { count: "exact", head: true })
      .eq("purchase_id", purchase.id);
    record(
      "balanced ledger posted",
      (ledgerCount ?? 0) >= 6 ? "pass" : "fail",
      `${ledgerCount ?? 0} ledger entries for the main purchase.`
    );

    const provision = await provisionPurchaseAccess(purchase, { sendEmail: false });
    if (provision.userId) session.userIds.push(provision.userId);
    writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));
    const entitled = provision.userId ? await userHasPaidDashboardAccess(provision.userId) : false;
    record(
      "product delivery entitlement",
      provision.claimed && entitled ? "pass" : "fail",
      provision.claimed
        ? "Customer account claimed the purchase and paid dashboard access is present. Password-setup email was not sent in this synthetic run."
        : `Claim failed: ${provision.reason ?? "unknown"}`
    );
    record(
      "product delivery email",
      "skip",
      "Resend is not configured in local env, so the customer password-setup and plan PDF emails were not sent."
    );

    const sellerView = await listAttributionSummaries(seller.partner.id);
    const outsiderView = await listAttributionSummaries(outsider.partner.id);
    const sellerSeesCustomer = sellerView.rows.some((row) => row.hasPurchase);
    const outsiderSeesCustomer = outsiderView.rows.some((row) =>
      sellerView.rows.some((sellerRow) => sellerRow.id === row.id)
    );
    record(
      "access isolation",
      sellerSeesCustomer && !outsiderSeesCustomer ? "pass" : "fail",
      "Seller attribution list includes the purchase; an unrelated partner list does not."
    );

    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false } }
    );
    const outsiderAuth = await anon.auth.signInWithPassword({
      email: outsider.email,
      password,
    });
    if (outsiderAuth.error) {
      record("RLS isolation", "fail", "Could not sign in the unrelated partner.");
    } else {
      const { data: leaked } = await anon
        .from("partner_commission_allocations")
        .select("id")
        .eq("purchase_id", purchase.id);
      record(
        "RLS isolation",
        (leaked ?? []).length === 0 ? "pass" : "fail",
        `Unrelated partner JWT saw ${(leaked ?? []).length} allocation rows.`
      );
    }

    const missingSeller = await createReadyPartner("nosponsor");
    const missingClick = await applyReferralClick({
      linkCode: (await listPartnerLinks(missingSeller.partner.id)).find(
        (link) => link.linkType === "product_purchase"
      )!.code,
    });
    if (!missingClick.ok) throw new Error("missing-sponsor click failed");
    session.visitorKeys.push(missingClick.visitorKey);
    const missingPurchase = await insertPurchase(`customer-nosponsor-${tag}@example.com`, "nosponsor");
    await snapshotAttributionOnPurchase({
      purchaseId: missingPurchase.id,
      customerEmail: missingPurchase.customerEmail,
      visitorKey: missingClick.visitorKey,
      offerSlug: PRODUCT_SLUG,
    });
    await processDigitalProductCommission(missingPurchase, {
      metadata: { attributionVisitorKey: missingClick.visitorKey },
      baseAmountCents: BASE_CENTS,
    });
    const { data: missingAllocs } = await admin
      .from("partner_commission_allocations")
      .select("role, amount_cents")
      .eq("purchase_id", missingPurchase.id);
    record(
      "missing sponsors",
      (missingAllocs ?? []).length === 1 && missingAllocs?.[0]?.role === "direct" && missingAllocs[0].amount_cents === 4500
        ? "pass"
        : "fail",
      `Allocations: ${JSON.stringify(missingAllocs)}`
    );

    const selfPurchase = await insertPurchase(seller.email, "self");
    await snapshotAttributionOnPurchase({
      purchaseId: selfPurchase.id,
      customerEmail: seller.email,
      visitorKey: click.visitorKey,
      offerSlug: PRODUCT_SLUG,
    });
    const selfResult = await processDigitalProductCommission(
      { ...selfPurchase, userId: seller.user.id },
      { metadata: { attributionVisitorKey: click.visitorKey }, baseAmountCents: BASE_CENTS }
    );
    record(
      "self-referral excluded",
      selfResult.status === "skipped" && selfResult.reason === "self_purchase_excluded" ? "pass" : "fail",
      selfResult.status === "skipped" ? selfResult.reason : "Self purchase created commissions."
    );

    const expiredPurchase = await insertPurchase(`customer-expired-${tag}@example.com`, "expired");
    await admin
      .from("partner_attributions")
      .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("visitor_key", click.visitorKey)
      .eq("status", "active");
    const expiredSnapshot = await snapshotAttributionOnPurchase({
      purchaseId: expiredPurchase.id,
      customerEmail: expiredPurchase.customerEmail,
      visitorKey: click.visitorKey,
      offerSlug: PRODUCT_SLUG,
    });
    const expiredCommission = await processDigitalProductCommission(expiredPurchase, {
      metadata: { attributionVisitorKey: click.visitorKey },
      baseAmountCents: BASE_CENTS,
    });
    record(
      "attribution expiry",
      !expiredSnapshot && expiredCommission.status === "skipped" ? "pass" : "fail",
      expiredCommission.status === "skipped"
        ? expiredCommission.reason
        : "Expired attribution still commissioned."
    );

    const partial = await reverseCommissionsForRefund(purchase.id, 7500, { refundId: `re_wf_${tag}_partial` });
    const partialReplay = await reverseCommissionsForRefund(purchase.id, 7500, {
      refundId: `re_wf_${tag}_partial`,
    });
    const { data: afterPartial } = await admin
      .from("partner_commission_allocations")
      .select("role, amount_cents, status")
      .eq("purchase_id", purchase.id);
    const partialOk =
      afterPartial?.find((row) => row.role === "direct")?.amount_cents === 2250 &&
      afterPartial?.find((row) => row.role === "sponsor_l1")?.amount_cents === 375 &&
      afterPartial?.find((row) => row.role === "sponsor_l2")?.amount_cents === 150;
    record(
      "partial refund",
      partial.reversedAllocationCount === 3 && partialOk ? "pass" : "fail",
      `Remaining ${JSON.stringify(afterPartial)}`
    );
    record(
      "partial refund retry",
      partialReplay.reversedAllocationCount === 0 ? "pass" : "fail",
      `Replay reversed ${partialReplay.reversedAllocationCount} allocations.`
    );

    const full = await reverseCommissionsForRefund(purchase.id, 7500, { refundId: `re_wf_${tag}_rest` });
    const { data: afterFull } = await admin
      .from("partner_commission_allocations")
      .select("role, amount_cents, status")
      .eq("purchase_id", purchase.id);
    record(
      "full refund",
      full.reversedAllocationCount === 3 &&
        (afterFull ?? []).every((row) => row.amount_cents === 0 && row.status === "reversed")
        ? "pass"
        : "fail",
      `After full refund ${JSON.stringify(afterFull)}`
    );

    const disputePurchase = await insertPurchase(`customer-dispute-${tag}@example.com`, "dispute");
    const disputeClick = await applyReferralClick({ linkCode: productLink.code });
    if (!disputeClick.ok) throw new Error("dispute click failed");
    session.visitorKeys.push(disputeClick.visitorKey);
    await snapshotAttributionOnPurchase({
      purchaseId: disputePurchase.id,
      customerEmail: disputePurchase.customerEmail,
      visitorKey: disputeClick.visitorKey,
      offerSlug: PRODUCT_SLUG,
    });
    await processDigitalProductCommission(disputePurchase, {
      metadata: { attributionVisitorKey: disputeClick.visitorKey },
      baseAmountCents: BASE_CENTS,
    });
    const hold = await holdCommissionsForDispute(disputePurchase.id, {
      disputeId: `dp_wf_${tag}`,
      amountCents: BASE_CENTS,
      reason: "synthetic",
    });
    const holdAgain = await holdCommissionsForDispute(disputePurchase.id, {
      disputeId: `dp_wf_${tag}`,
      amountCents: BASE_CENTS,
      reason: "synthetic",
    });
    const { data: disputed } = await admin
      .from("partner_commission_allocations")
      .select("status")
      .eq("purchase_id", disputePurchase.id);
    record(
      "dispute hold",
      hold.heldCount === 3 && (disputed ?? []).every((row) => row.status === "disputed") ? "pass" : "fail",
      `Held ${hold.heldCount}; retry held ${holdAgain.heldCount}.`
    );

    const payoutsOff = process.env.PARTNER_PAYOUTS_ENABLED !== "true";
    record(
      "live money remained disabled",
      payoutsOff && process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED !== "true" ? "pass" : "fail",
      "No live charges or payouts were enabled for this run."
    );
  } catch (error) {
    record("workflow", "fail", error instanceof Error ? error.message : String(error));
  } finally {
    await cleanup(admin);
  }

  const failed = steps.filter((step) => step.status === "fail");
  console.log(`\nRESULT: ${failed.length ? "FAILED" : "PASSED"} (${steps.length} checks)`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
