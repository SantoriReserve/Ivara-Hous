/**
 * Isolated partner test configuration.
 * Loads `.env.test.local` only. Never loads `.env.local`, and never falls back
 * to production Supabase project `plwxhpfanbfoomqswhir`.
 */
import { config } from "dotenv";
import { existsSync } from "fs";
import { resolve } from "path";

export const PRODUCTION_SUPABASE_HOST = "plwxhpfanbfoomqswhir.supabase.co";
export const ISOLATED_ENV_FILE = ".env.test.local";

const ISOLATED_DATABASE_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

const ACCOUNTING_KEYS = ["STRIPE_SECRET_KEY"] as const;

const PAYMENT_AND_DELIVERY_KEYS = [
  "STRIPE_SECRET_KEY",
  "STRIPE_PRICE_ID",
  "STRIPE_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "PARTNER_TEST_CUSTOMER_EMAIL",
] as const;

function fail(message: string): never {
  console.error("FAIL:", message);
  process.exit(1);
}

function supabaseHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

export function loadIsolatedPartnerEnv(): void {
  const envPath = resolve(process.cwd(), ISOLATED_ENV_FILE);
  if (!existsSync(envPath)) {
    fail(
      `Missing ${ISOLATED_ENV_FILE}. Isolated partner tests do not load .env.local and do not fall back to production.`
    );
  }
  config({ path: envPath, override: true, quiet: true });
}

export function assertIsolatedSupabase(): void {
  for (const key of ISOLATED_DATABASE_KEYS) {
    if (!process.env[key]?.trim()) {
      fail(`Missing ${key} in ${ISOLATED_ENV_FILE}`);
    }
  }
  const host = supabaseHost(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  if (!host) {
    fail("NEXT_PUBLIC_SUPABASE_URL is not a valid URL");
  }
  if (host === PRODUCTION_SUPABASE_HOST) {
    fail(
      "Refusing to run against production Supabase project plwxhpfanbfoomqswhir. Use an isolated test database."
    );
  }
}

export function assertIsolatedStripeTestKey(): void {
  for (const key of ACCOUNTING_KEYS) {
    if (!process.env[key]?.trim()) {
      fail(`Missing ${key} in ${ISOLATED_ENV_FILE}`);
    }
  }
  const stripeKey = process.env.STRIPE_SECRET_KEY ?? "";
  if (stripeKey.startsWith("sk_live_")) {
    fail("Live Stripe key present. Isolated partner tests require sk_test_.");
  }
  if (!stripeKey.startsWith("sk_test_")) {
    fail("STRIPE_SECRET_KEY must start with sk_test_.");
  }
  if (process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED === "true") {
    fail("live attributed payments must stay false");
  }
  if (process.env.PARTNER_PAYOUTS_ENABLED === "true") {
    fail("payouts must stay false");
  }
}

export function assertIsolatedPaymentAndDeliveryEnv(): void {
  assertIsolatedStripeTestKey();
  for (const key of PAYMENT_AND_DELIVERY_KEYS) {
    if (!process.env[key]?.trim()) {
      fail(`Missing ${key} in ${ISOLATED_ENV_FILE}`);
    }
  }
  if (!(process.env.STRIPE_PRICE_ID ?? "").startsWith("price_")) {
    fail("STRIPE_PRICE_ID must be a Stripe test-mode price id.");
  }
  if (!(process.env.STRIPE_WEBHOOK_SECRET ?? "").startsWith("whsec_")) {
    fail("STRIPE_WEBHOOK_SECRET must be a Stripe webhook signing secret.");
  }
}

export function requireIsolatedPartnerDatabase(): void {
  loadIsolatedPartnerEnv();
  assertIsolatedSupabase();
}

/** Synthetic ledger tests. Needs an isolated DB and a Stripe test key for the accrual gate. */
export function requireIsolatedPartnerAccountingEnv(): void {
  requireIsolatedPartnerDatabase();
  assertIsolatedStripeTestKey();
}

/** Stripe Checkout + Resend delivery tests against an authorized test inbox. */
export function requireIsolatedPartnerPurchaseEnv(): void {
  requireIsolatedPartnerDatabase();
  assertIsolatedPaymentAndDeliveryEnv();
}
