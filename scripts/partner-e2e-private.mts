/**
 * Synthetic signed-in Partner Platform E2E (no Stripe charges).
 *
 *   npx tsx scripts/partner-e2e-private.mts
 *   npx tsx scripts/partner-e2e-private.mts --cleanup   # remove tracked run
 *
 * Writes credentials to .partner-e2e-session.local (gitignored).
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "crypto";
import { writeFileSync, readFileSync, existsSync, unlinkSync } from "fs";
import { join } from "path";

config({ path: ".env.local", quiet: true });

const SESSION_FILE = join(process.cwd(), ".partner-e2e-session.local");
const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

type Step = { name: string; status: "pass" | "fail" | "skip"; detail?: string };

function fail(message: string): never {
  console.error("FAIL:", message);
  process.exit(1);
}

function requireEnv(): void {
  for (const key of REQUIRED) {
    if (!process.env[key]?.trim()) fail(`Missing ${key} in .env.local`);
  }
  if ((process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_")) {
    fail("Live Stripe key present — aborting synthetic partner E2E");
  }
  if (process.env.PARTNER_PUBLIC_ENROLLMENT_ENABLED === "true") fail("public enrollment must stay false");
  if (process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED === "true") {
    fail("live attributed payments must stay false");
  }
  if (process.env.PARTNER_PAYOUTS_ENABLED === "true") fail("payouts must stay false");
}

function stamp(): string {
  return `${Date.now()}-${randomBytes(3).toString("hex")}`;
}

async function cleanup(admin: SupabaseClient, sessionPath = SESSION_FILE) {
  if (!existsSync(sessionPath)) {
    console.log("No session file to clean up.");
    return;
  }
  const session = JSON.parse(readFileSync(sessionPath, "utf8")) as {
    userIds?: string[];
    purchaseIds?: string[];
    tag?: string;
  };
  for (const id of session.purchaseIds ?? []) {
    await admin.from("partner_commission_allocations").delete().eq("purchase_id", id);
    await admin.from("partner_attributions").delete().eq("purchase_id", id);
    await admin.from("purchases").delete().eq("id", id);
  }
  for (const userId of session.userIds ?? []) {
    const { data: partner } = await admin.from("partners").select("id").eq("user_id", userId).maybeSingle();
    if (partner?.id) {
      await admin.from("partner_links").delete().eq("partner_id", partner.id);
      await admin.from("partner_travel_introductions").delete().eq("partner_id", partner.id);
      await admin.from("partner_opportunities").delete().eq("partner_id", partner.id);
      await admin.from("partner_support_tickets").delete().eq("partner_id", partner.id);
      await admin.from("partner_agreement_acceptances").delete().eq("partner_id", partner.id);
      await admin.from("partners").delete().eq("id", partner.id);
    }
    await admin.from("partner_invitations").delete().eq("accepted_by_user_id", userId);
    await admin.auth.admin.deleteUser(userId);
  }
  // Orphan invitations for this tag
  if (session.tag) {
    await admin.from("partner_invitations").delete().like("note", `e2e-${session.tag}%`);
  }
  unlinkSync(sessionPath);
  console.log("Cleanup complete for synthetic E2E session.");
}

async function main() {
  requireEnv();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  if (process.argv.includes("--cleanup")) {
    await cleanup(admin);
    return;
  }

  const steps: Step[] = [];
  const pass = (name: string, detail?: string) => steps.push({ name, status: "pass", detail });
  const skip = (name: string, detail: string) => steps.push({ name, status: "skip", detail });
  const stepFail = (name: string, detail: string) => {
    steps.push({ name, status: "fail", detail });
    console.error(`FAIL [${name}] ${detail}`);
  };

  const { error: partnersErr } = await admin.from("partners").select("id").limit(1);
  if (partnersErr) fail(`partners unavailable: ${partnersErr.message}`);

  const tag = stamp();
  const password = `E2e!${createHash("sha256").update(tag).digest("hex").slice(0, 12)}Aa1`;
  const emails = {
    l2: `partner-e2e-l2-${tag}@ivarahous.test`,
    l1: `partner-e2e-l1-${tag}@ivarahous.test`,
    seller: `partner-e2e-seller-${tag}@ivarahous.test`,
    unrelated: `partner-e2e-unrelated-${tag}@ivarahous.test`,
    customer: `partner-e2e-customer-${tag}@ivarahous.test`,
    staff: `partner-e2e-staff-${tag}@ivarahous.test`,
  };

  console.log("Partner private E2E — synthetic only, no Stripe charges");
  console.log("Supabase host:", new URL(url).host);

  const {
    createInvitation,
    createPartnerFromInvitation,
    ensurePartnerLinks,
    getPartnerByUserId,
    listCommissions,
    getEarningsSummary,
    getNetworkAggregate,
    updateOnboardingState,
    updatePartnerProfile,
    markKnowledgeCheckPassed,
    acceptAgreements,
    setSalesEligible,
    PartnerError,
  } = await import("../src/lib/partner/partner-repository");
  const {
    createTravelIntroduction,
    listTravelIntroductions,
    createOpportunity,
    listOpportunities,
    findOpportunityDuplicates,
  } = await import("../src/lib/partner/partner-portal-repository");
  const { processDigitalProductCommission } = await import("../src/lib/partner/commission-service");
  const { PARTNER_AGREEMENT_VERSIONS } = await import("../src/lib/partner/partner-config");
  const { assertValidSponsorAssignment } = await import("../src/lib/partner/partner-repository");

  const userIds: string[] = [];
  const purchaseIds: string[] = [];

  async function createAuthUser(email: string, fullName: string): Promise<string> {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, synthetic: true, e2e_tag: tag },
    });
    if (error || !data.user) fail(`createUser ${email}: ${error?.message}`);
    userIds.push(data.user.id);
    return data.user.id;
  }

  // --- Invitations + registration chain ---
  const l2UserId = await createAuthUser(emails.l2, "[SYNTHETIC] Sponsor L2");
  const invL2 = await createInvitation({ note: `e2e-${tag}-l2`, email: emails.l2 });
  const l2 = await createPartnerFromInvitation({
    userId: l2UserId,
    email: emails.l2,
    fullName: "[SYNTHETIC] Sponsor L2",
    invitationCode: invL2.code,
    isTestAccount: true,
  });
  pass("invitation.create_l2", invL2.code.slice(0, 6) + "…");

  const l1UserId = await createAuthUser(emails.l1, "[SYNTHETIC] Sponsor L1");
  const invL1 = await createInvitation({
    note: `e2e-${tag}-l1`,
    email: emails.l1,
    sponsorPartnerId: l2.id,
  });
  const l1 = await createPartnerFromInvitation({
    userId: l1UserId,
    email: emails.l1,
    fullName: "[SYNTHETIC] Sponsor L1",
    invitationCode: invL1.code,
    isTestAccount: true,
  });
  if (l1.sponsorPartnerId !== l2.id) stepFail("registration.sponsor_l1", "sponsor not L2");
  else pass("registration.sponsor_l1");

  const sellerUserId = await createAuthUser(emails.seller, "[SYNTHETIC] Seller");
  const invSeller = await createInvitation({
    note: `e2e-${tag}-seller`,
    email: emails.seller,
    sponsorPartnerId: l1.id,
  });
  let seller = await createPartnerFromInvitation({
    userId: sellerUserId,
    email: emails.seller,
    fullName: "[SYNTHETIC] Seller",
    invitationCode: invSeller.code,
    isTestAccount: true,
  });
  if (seller.sponsorPartnerId !== l1.id) stepFail("registration.seller_sponsor", "expected L1");
  else pass("registration.seller");

  const unrelatedUserId = await createAuthUser(emails.unrelated, "[SYNTHETIC] Unrelated");
  const invU = await createInvitation({ note: `e2e-${tag}-unrelated`, email: emails.unrelated });
  const unrelated = await createPartnerFromInvitation({
    userId: unrelatedUserId,
    email: emails.unrelated,
    fullName: "[SYNTHETIC] Unrelated",
    invitationCode: invU.code,
    isTestAccount: true,
  });
  pass("registration.unrelated");

  // Customer auth user (no partner row) — for isolation / synthetic purchase email only
  const customerUserId = await createAuthUser(emails.customer, "[SYNTHETIC] Customer");
  pass("customer.synthetic_account");

  // Staff placeholder user (not auto-admin; documents staff role for UI review notes)
  await createAuthUser(emails.staff, "[SYNTHETIC] Staff Placeholder");
  pass("staff.synthetic_placeholder", "Not granted admin; use existing admin PIN/allowlist for staff UI");

  // Self-sponsorship / cycle guards
  try {
    await assertValidSponsorAssignment({ partnerId: l2.id, sponsorPartnerId: l2.id });
    stepFail("guard.self_sponsor", "should throw");
  } catch (error) {
    if (error instanceof PartnerError && error.code === "self_sponsorship") pass("guard.self_sponsor");
    else stepFail("guard.self_sponsor", String(error));
  }
  try {
    await assertValidSponsorAssignment({ partnerId: l2.id, sponsorPartnerId: seller.id });
    stepFail("guard.circular_sponsor", "seller→…→l2 cycle should throw");
  } catch (error) {
    if (error instanceof PartnerError && error.code === "circular_sponsor") pass("guard.circular_sponsor");
    else stepFail("guard.circular_sponsor", String(error));
  }

  // --- Onboarding persistence ---
  seller = await updateOnboardingState(seller.id, 3, {
    countryCode: "US",
    activities: ["digital_products"],
    channels: ["instagram"],
    synthetic: true,
  });
  if (seller.onboardingStep !== 3 || seller.accountStatus !== "onboarding") {
    stepFail("onboarding.persist", `step=${seller.onboardingStep} status=${seller.accountStatus}`);
  } else pass("onboarding.persist");

  seller = await markKnowledgeCheckPassed(seller.id);
  seller = await acceptAgreements(seller.id, {
    terms: true,
    privacy: true,
    marketingRules: true,
    userAgent: "partner-e2e-private",
  });
  if (
    seller.termsVersionAccepted !== PARTNER_AGREEMENT_VERSIONS.terms ||
    !seller.knowledgeCheckPassedAt
  ) {
    stepFail("onboarding.agreements", "missing acceptance");
  } else pass("onboarding.agreements_and_knowledge");

  seller = await updatePartnerProfile(seller.id, { countryCode: "US" });
  seller = await setSalesEligible(seller.id, true);
  if (!seller.salesEligible || seller.accountStatus !== "qualified") {
    stepFail("onboarding.sales_eligible", seller.accountStatus);
  } else pass("onboarding.sales_eligible");

  // Complete L1/L2 similarly for commission eligibility
  for (const p of [l1, l2]) {
    await markKnowledgeCheckPassed(p.id);
    await acceptAgreements(p.id);
    await updatePartnerProfile(p.id, { countryCode: "US" });
    await setSalesEligible(p.id, true);
  }
  pass("onboarding.sponsors_qualified");

  // --- Login (anon client) ---
  const anonClient = createClient(url, anon, { auth: { persistSession: false } });
  const { data: signIn, error: signInError } = await anonClient.auth.signInWithPassword({
    email: emails.seller,
    password,
  });
  if (signInError || !signIn.session) stepFail("login.password", signInError?.message ?? "no session");
  else pass("login.password");

  const sellerByUser = await getPartnerByUserId(sellerUserId);
  if (!sellerByUser || sellerByUser.id !== seller.id) stepFail("login.partner_record", "mismatch");
  else pass("login.partner_record");

  // Wrong password
  const { error: badLogin } = await anonClient.auth.signInWithPassword({
    email: emails.seller,
    password: "WrongPassword!999",
  });
  if (!badLogin) stepFail("login.rejects_bad_password", "unexpected success");
  else pass("login.rejects_bad_password");

  // --- Password recovery (generate link only — no email to real customers) ---
  const { data: recovery, error: recoveryError } = await admin.auth.admin.generateLink({
    type: "recovery",
    email: emails.seller,
  });
  if (recoveryError || !recovery.properties?.action_link) {
    stepFail("password_recovery.generate_link", recoveryError?.message ?? "no link");
  } else {
    pass("password_recovery.generate_link", "synthetic email only; link generated server-side");
  }

  // --- Links + dashboard data ---
  const links = await ensurePartnerLinks(seller.id);
  if (links.length < 3) stepFail("links.ensure", `count=${links.length}`);
  else pass("links.ensure", links.map((l) => l.linkType).join(","));

  const productLink = links.find((l) => l.linkType === "product_purchase");
  const travelLink = links.find((l) => l.linkType === "travel_inquiry");
  const oppLink = links.find((l) => l.linkType === "business_opportunity");

  // Travel introduction workflow
  const travel = await createTravelIntroduction({
    partnerId: seller.id,
    linkId: travelLink?.id ?? null,
    travelerName: "[SYNTHETIC] Traveler Ada",
    travelerEmail: `partner-e2e-traveler-${tag}@ivarahous.test`,
    destination: "Amalfi Coast",
    travelDates: "Synthetic test dates",
    partySize: "2",
    budgetRange: "Synthetic",
    preferences: "E2E synthetic travel intro — not a real booking",
    followUpPermission: true,
  });
  const travels = await listTravelIntroductions(seller.id);
  if (!travels.some((t) => t.id === travel.id)) stepFail("travel.create_list", "missing");
  else pass("travel.create_list");

  const unrelatedTravels = await listTravelIntroductions(unrelated.id);
  if (unrelatedTravels.some((t) => t.id === travel.id)) {
    stepFail("isolation.travel", "unrelated saw seller travel");
  } else pass("isolation.travel");

  // Campaign / opportunity workflow
  const createdOpp = await createOpportunity({
    partnerId: seller.id,
    linkId: oppLink?.id ?? null,
    companyName: "[SYNTHETIC] Hotel E2E",
    propertyName: "Synthetic Property",
    contactName: "[SYNTHETIC] Contact",
    contactEmail: `partner-e2e-hotel-${tag}@ivarahous.test`,
    contactSource: "e2e",
    needs: "Synthetic campaign intro — not a real prospect claim",
    budgetRange: "n/a",
  });
  const opportunity = createdOpp.opportunity;
  const opps = await listOpportunities(seller.id);
  if (!opps.some((o) => o.id === opportunity.id)) stepFail("opportunity.create_list", "missing");
  else pass("opportunity.create_list");

  const dupes = await findOpportunityDuplicates({
    companyName: "[SYNTHETIC] Hotel E2E",
    contactEmail: `partner-e2e-hotel-${tag}@ivarahous.test`,
  });
  if (!dupes.some((d) => d.id === opportunity.id)) stepFail("opportunity.duplicate_check", "no match");
  else pass("opportunity.duplicate_check");

  // Second registration should flag duplicate_review
  const second = await createOpportunity({
    partnerId: unrelated.id,
    companyName: "[SYNTHETIC] Hotel E2E",
    contactName: "[SYNTHETIC] Other",
    contactEmail: `partner-e2e-hotel-${tag}@ivarahous.test`,
    needs: "Synthetic duplicate attempt",
  });
  if (!second.duplicateReview || second.opportunity.status !== "duplicate_review") {
    stepFail("opportunity.duplicate_flag", second.opportunity.status);
  } else pass("opportunity.duplicate_flag");

  const unrelatedOpps = await listOpportunities(unrelated.id);
  if (unrelatedOpps.some((o) => o.id === opportunity.id)) {
    stepFail("isolation.opportunity", "unrelated saw seller opportunity");
  } else pass("isolation.opportunity");

  // Synthetic purchase + commissions (no Stripe)
  const purchaseId = crypto.randomUUID();
  purchaseIds.push(purchaseId);
  const sessionId = `cs_test_e2e_${tag}`;
  const { error: purchaseError } = await admin.from("purchases").insert({
    id: purchaseId,
    customer_email: emails.customer,
    stripe_checkout_session_id: sessionId,
    stripe_payment_intent_id: `pi_test_e2e_${tag}`,
    product_slug: "40-day-creator-development-plan",
    amount_cents: 15000,
    currency: "usd",
    status: "completed",
    purchased_at: new Date().toISOString(),
    attributed_partner_id: seller.id,
  });
  if (purchaseError) fail(`purchase insert: ${purchaseError.message}`);

  await admin.from("partner_attributions").insert({
    partner_id: seller.id,
    customer_email: emails.customer,
    offer_slug: "40-day-creator-development-plan",
    status: "active",
    expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
    purchase_id: purchaseId,
    source: "e2e_synthetic",
    metadata: { synthetic: true, label: "[SYNTHETIC] E2E attribution" },
  });

  const commission = await processDigitalProductCommission(
    {
      id: purchaseId,
      assessmentId: null,
      customerEmail: emails.customer,
      stripeCustomerId: null,
      stripeCheckoutSessionId: sessionId,
      stripePaymentIntentId: `pi_test_e2e_${tag}`,
      productSlug: "40-day-creator-development-plan",
      amountCents: 15000,
      currency: "usd",
      status: "completed",
      purchasedAt: new Date().toISOString(),
      userId: customerUserId,
      claimedAt: null,
    } as never,
    {
      baseAmountCents: 15000,
      metadata: { partnerAttributedCheckout: "1", partnerReferralCode: seller.referralCode },
    }
  );

  if (commission.status !== "processed") {
    // Stripe key unset → accrual env may block. Force test mode for this process only via env.
    if (commission.reason?.includes("stripe_key") || commission.reason?.includes("accrual")) {
      process.env.STRIPE_SECRET_KEY = "sk_test_e2e_synthetic_not_a_real_key";
      const retry = await processDigitalProductCommission(
        {
          id: purchaseId,
          assessmentId: null,
          customerEmail: emails.customer,
          stripeCustomerId: null,
          stripeCheckoutSessionId: sessionId,
          stripePaymentIntentId: `pi_test_e2e_${tag}`,
          productSlug: "40-day-creator-development-plan",
          amountCents: 15000,
          currency: "usd",
          status: "completed",
          purchasedAt: new Date().toISOString(),
          userId: customerUserId,
          claimedAt: null,
        } as never,
        {
          baseAmountCents: 15000,
          metadata: { partnerAttributedCheckout: "1", partnerReferralCode: seller.referralCode },
        }
      );
      if (retry.status !== "processed") {
        stepFail("commissions.process", retry.status === "skipped" ? retry.reason : "failed");
      } else pass("commissions.process", "used synthetic sk_test_ marker for accrual gate only");
    } else {
      stepFail("commissions.process", commission.reason);
    }
  } else pass("commissions.process");

  const { data: allocations } = await admin
    .from("partner_commission_allocations")
    .select("partner_id, role, amount_cents")
    .eq("purchase_id", purchaseId);
  const byRole = Object.fromEntries((allocations ?? []).map((r) => [r.role, r]));
  if (Number(byRole.direct?.amount_cents) !== 4500) stepFail("commissions.direct", String(byRole.direct?.amount_cents));
  else pass("commissions.direct_4500");
  if (Number(byRole.sponsor_l1?.amount_cents) !== 750) stepFail("commissions.l1", String(byRole.sponsor_l1?.amount_cents));
  else pass("commissions.l1_750");
  if (Number(byRole.sponsor_l2?.amount_cents) !== 300) stepFail("commissions.l2", String(byRole.sponsor_l2?.amount_cents));
  else pass("commissions.l2_300");
  if ((allocations ?? []).some((r) => r.partner_id === unrelated.id)) {
    stepFail("isolation.commissions", "unrelated received commission");
  } else pass("isolation.commissions");

  // Dashboard section data probes
  const earnings = await getEarningsSummary(seller.id);
  const commissions = await listCommissions(seller.id, { limit: 20 });
  const network = await getNetworkAggregate(seller.id);
  if (earnings.directPendingCents + earnings.sponsorPendingCents <= 0 && commissions.length === 0) {
    stepFail("dashboard.earnings", "empty after commission");
  } else pass("dashboard.earnings");
  if (network.directInviteCount < 0) stepFail("dashboard.network", "invalid");
  else pass("dashboard.network", `directInvites=${network.directInviteCount}`);

  // Idempotent commission retry
  await processDigitalProductCommission(
    {
      id: purchaseId,
      assessmentId: null,
      customerEmail: emails.customer,
      stripeCustomerId: null,
      stripeCheckoutSessionId: sessionId,
      stripePaymentIntentId: `pi_test_e2e_${tag}`,
      productSlug: "40-day-creator-development-plan",
      amountCents: 15000,
      currency: "usd",
      status: "completed",
      purchasedAt: new Date().toISOString(),
      userId: customerUserId,
      claimedAt: null,
    } as never,
    { baseAmountCents: 15000, metadata: { partnerAttributedCheckout: "1" } }
  );
  const { count } = await admin
    .from("partner_commission_allocations")
    .select("id", { count: "exact", head: true })
    .eq("purchase_id", purchaseId);
  if ((count ?? 0) !== 3) stepFail("commissions.idempotent", `count=${count}`);
  else pass("commissions.idempotent");

  // Payment-dependent features explicitly skipped
  skip("stripe.checkout", "Payment-dependent — Stripe test credentials not configured — no charges");
  skip("stripe.refund_webhook", "Payment-dependent — requires Stripe test webhook");
  skip("payouts.live", "Payment-dependent — PARTNER_PAYOUTS_ENABLED=false");
  skip(
    "admin.ui_authenticated",
    "Covered separately by: npx tsx scripts/partner-admin-e2e-pin.mts (keeps review accounts)"
  );

  // Persist session for browser review + cleanup
  const sessionPayload = {
    tag,
    createdAt: new Date().toISOString(),
    label: "[SYNTHETIC] Partner E2E session — safe to delete",
    supabaseHost: new URL(url).host,
    password,
    emails,
    userIds,
    purchaseIds,
    partnerIds: {
      l2: l2.id,
      l1: l1.id,
      seller: seller.id,
      unrelated: unrelated.id,
    },
    referralCode: seller.referralCode,
    linkCodes: Object.fromEntries(links.map((l) => [l.linkType, l.code])),
    reviewUrl: "http://localhost:3000/partners/login",
    flags: {
      publicEnrollment: false,
      liveAttributedPayments: false,
      payouts: false,
    },
  };
  writeFileSync(SESSION_FILE, JSON.stringify(sessionPayload, null, 2), { mode: 0o600 });

  const failed = steps.filter((s) => s.status === "fail");
  console.log("\n=== Results ===");
  for (const s of steps) {
    console.log(`${s.status.toUpperCase().padEnd(4)} ${s.name}${s.detail ? ` — ${s.detail}` : ""}`);
  }
  console.log(`\nSummary: ${steps.filter((s) => s.status === "pass").length} pass, ${failed.length} fail, ${steps.filter((s) => s.status === "skip").length} skip`);
  console.log(`Credentials written to ${SESSION_FILE} (gitignored).`);
  console.log(`Seller login: ${emails.seller}`);
  console.log(`Review URL: http://localhost:3000/partners/login`);
  console.log(`Cleanup: npx tsx scripts/partner-e2e-private.mts --cleanup`);

  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
