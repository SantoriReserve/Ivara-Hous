/**
 * Isolated labeled preview seed. Never runs against production.
 * Creates two sponsor levels, enough $150 test sales to meet the $50 minimum,
 * and leaves the existing info@ purchase untouched.
 */
import { randomBytes } from "crypto";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { createClient } from "@supabase/supabase-js";
import { requireIsolatedPartnerAccountingEnv } from "./partner-isolated-env.mts";

const PREVIEW_FILE = ".partner-preview.local";
const PRODUCT_SLUG = "40-day-creator-development-plan";
const SALE_COUNT = 17;

type PreviewSession = {
  password: string;
  partners: Array<{ email: string; username: string; partnerId: string; userId: string }>;
};

function nowIso() {
  return new Date().toISOString();
}

async function main() {
  requireIsolatedPartnerAccountingEnv();
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const {
    acceptAgreements,
    createInvitation,
    createPartnerFromInvitation,
    ensurePartnerLinks,
    getPartnerByUserId,
    markKnowledgeCheckPassed,
    setPartnerUsername,
    setSalesEligible,
    updateOnboardingState,
  } = await import("../src/lib/partner/partner-repository");
  const { processDigitalProductCommission } = await import("../src/lib/partner/commission-service");

  const session: PreviewSession = existsSync(PREVIEW_FILE)
    ? (JSON.parse(readFileSync(PREVIEW_FILE, "utf8")) as PreviewSession)
    : { password: `Preview-${randomBytes(6).toString("hex")}`, partners: [] };

  const specs = [
    { username: "preview-l2", email: "partner-preview-l2@example.com", name: "[SYNTHETIC] Preview L2", sponsorUsername: null },
    { username: "preview-l1", email: "partner-preview-l1@example.com", name: "[SYNTHETIC] Preview L1", sponsorUsername: "preview-l2" },
    {
      username: "preview-seller",
      email: "partner-preview-seller@example.com",
      name: "[SYNTHETIC] Preview Seller",
      sponsorUsername: "preview-l1",
    },
  ] as const;

  const byUsername = new Map(session.partners.map((row) => [row.username, row]));

  for (const spec of specs) {
    const existing = byUsername.get(spec.username);
    if (existing) continue;

    const { data: created, error } = await admin.auth.admin.createUser({
      email: spec.email,
      password: session.password,
      email_confirm: true,
      user_metadata: { full_name: spec.name, synthetic: true },
    });
    let userId = created.user?.id;
    if (error || !userId) {
      const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      userId = listed.data.users.find((user) => user.email === spec.email)?.id;
      if (!userId) throw error ?? new Error(`Could not create ${spec.email}`);
    }

    let partner = await getPartnerByUserId(userId);
    if (!partner) {
      const sponsor = spec.sponsorUsername
        ? session.partners.find((row) => row.username === spec.sponsorUsername)
        : null;
      const invitation = await createInvitation({
        email: spec.email,
        note: "isolated-preview",
        sponsorPartnerId: sponsor?.partnerId ?? null,
        invitedByUserId: userId,
        invitedByEmail: "info@ivarahous.com",
      });
      partner = await createPartnerFromInvitation({
        userId,
        email: spec.email,
        fullName: spec.name,
        invitationCode: invitation.code,
        isTestAccount: true,
      });
    }

    const stamp = nowIso();
    await updateOnboardingState(partner.id, 11, {
      countryCode: "US",
      offersAcknowledgedAt: stamp,
      scenariosAcknowledgedAt: stamp,
      compensationAcknowledgedAt: stamp,
      payoutNoticeAcknowledgedAt: stamp,
      completedAt: stamp,
      synthetic: true,
    });
    await markKnowledgeCheckPassed(partner.id);
    await acceptAgreements(partner.id);
    await setPartnerUsername(partner.id, spec.username);
    await setSalesEligible(partner.id, true);
    await ensurePartnerLinks(partner.id);
    await admin.from("partners").update({ country_code: "US", is_test_account: true }).eq("id", partner.id);

    const record = { email: spec.email, username: spec.username, partnerId: partner.id, userId };
    session.partners.push(record);
    byUsername.set(spec.username, record);
  }

  writeFileSync(PREVIEW_FILE, JSON.stringify(session, null, 2), { mode: 0o600 });

  const seller = byUsername.get("preview-seller");
  if (!seller) throw new Error("preview seller missing");

  const { count } = await admin
    .from("purchases")
    .select("id", { count: "exact", head: true })
    .eq("attributed_partner_id", seller.partnerId)
    .like("stripe_checkout_session_id", "cs_test_preview_%");

  const existingSales = count ?? 0;
  for (let index = existingSales; index < SALE_COUNT; index += 1) {
    const sessionId = `cs_test_preview_${seller.partnerId.slice(0, 8)}_${index + 1}`;
    const purchasedAt = nowIso();
    const { data: purchase, error } = await admin
      .from("purchases")
      .insert({
        customer_email: `preview-buyer-${index + 1}@example.com`,
        stripe_checkout_session_id: sessionId,
        product_slug: PRODUCT_SLUG,
        amount_cents: 15000,
        currency: "usd",
        status: "completed",
        purchased_at: purchasedAt,
        attributed_partner_id: seller.partnerId,
      })
      .select("id, customer_email, stripe_checkout_session_id, product_slug, amount_cents, currency, status, purchased_at, created_at, updated_at")
      .single();
    if (error || !purchase) throw new Error(error?.message ?? "purchase insert failed");

    await processDigitalProductCommission(
      {
        id: purchase.id as string,
        userId: null,
        assessmentId: null,
        customerEmail: purchase.customer_email as string,
        stripeCustomerId: null,
        stripeCheckoutSessionId: purchase.stripe_checkout_session_id as string,
        stripePaymentIntentId: null,
        productSlug: purchase.product_slug as string,
        amountCents: purchase.amount_cents as number,
        currency: purchase.currency as string,
        status: "completed",
        purchasedAt: purchase.purchased_at as string,
        claimedAt: null,
        createdAt: purchase.created_at as string,
        updatedAt: purchase.updated_at as string,
      },
      { baseAmountCents: 15000 }
    );
  }

  const { data: infoPurchase } = await admin
    .from("purchases")
    .select("id, assessment_id")
    .eq("id", "d2ed20c2-654a-40b8-805b-6f77c26ba371")
    .maybeSingle();

  console.log("preview_partners", session.partners.map((row) => row.username).join(","));
  console.log("preview_sales", SALE_COUNT);
  console.log("credentials_file", PREVIEW_FILE);
  console.log("info_purchase_untouched", infoPurchase?.assessment_id == null);
  console.log("live_payments", process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED);
  console.log("payouts", process.env.PARTNER_PAYOUTS_ENABLED);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
