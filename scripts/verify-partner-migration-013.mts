/**
 * Verifies Partner Platform migration 013 against the connected Supabase project.
 * Does not print secrets. Loads .env.production.local by default.
 *
 *   npx tsx scripts/verify-partner-migration-013.mts
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

// Prefer local test env. Do not let an empty vercel pull wipe required keys.
config({ path: ".env.local", quiet: true });
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  config({ path: ".env.production.local", quiet: true });
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const host = new URL(url).host;
const projectRef = host.split(".")[0] ?? host;
const supabase = createClient(url, key, { auth: { persistSession: false } });

const REQUIRED_TABLES = [
  "partners",
  "partner_invitations",
  "partner_offers",
  "partner_compensation_plans",
  "partner_links",
  "partner_referral_events",
  "partner_attributions",
  "partner_ledger_accounts",
  "partner_ledger_entries",
  "partner_commission_allocations",
  "partner_payout_batches",
  "partner_payout_items",
  "partner_travel_introductions",
  "partner_opportunities",
  "partner_resources",
  "partner_announcements",
  "partner_support_tickets",
  "partner_exceptions",
  "partner_agreement_acceptances",
  "partner_audit_events",
] as const;

async function tableExists(table: string): Promise<"ok" | "missing" | string> {
  const { error } = await supabase.from(table).select("*").limit(1);
  if (!error) return "ok";
  const msg = error.message.toLowerCase();
  if (msg.includes("does not exist") || error.code === "42P01" || msg.includes("could not find the table")) {
    return "missing";
  }
  return error.message;
}

async function purchasesHasPartnerColumns(): Promise<{
  attributedPartnerId: boolean;
  partnerAttributionId: boolean;
  detail?: string;
}> {
  // Probe columns via select; PostgREST errors if column missing.
  const attributed = await supabase.from("purchases").select("attributed_partner_id").limit(1);
  const attribution = await supabase.from("purchases").select("partner_attribution_id").limit(1);
  return {
    attributedPartnerId: !attributed.error,
    partnerAttributionId: !attribution.error,
    detail:
      attributed.error?.message || attribution.error?.message
        ? `${attributed.error?.message ?? ""} ${attribution.error?.message ?? ""}`.trim()
        : undefined,
  };
}

async function main() {
  console.log("Partner migration 013 verification");
  console.log(`Supabase host: ${host}`);
  console.log(`Project ref:   ${projectRef}`);
  console.log("");

  const missing: string[] = [];
  const errors: string[] = [];

  for (const table of REQUIRED_TABLES) {
    const status = await tableExists(table);
    if (status === "ok") {
      console.log(`  OK   ${table}`);
    } else if (status === "missing") {
      console.log(`  MISS ${table}`);
      missing.push(table);
    } else {
      console.log(`  ERR  ${table}: ${status}`);
      errors.push(`${table}: ${status}`);
    }
  }

  const purchaseCols = await purchasesHasPartnerColumns();
  console.log("");
  console.log(
    `purchases.attributed_partner_id: ${purchaseCols.attributedPartnerId ? "OK" : "MISSING"}`
  );
  console.log(
    `purchases.partner_attribution_id: ${purchaseCols.partnerAttributionId ? "OK" : "MISSING"}`
  );

  // Seed sanity (only if tables exist)
  if (!missing.includes("partner_compensation_plans") && !missing.includes("partner_offers")) {
    const { data: plans } = await supabase
      .from("partner_compensation_plans")
      .select("slug,status,direct_bps,sponsor_l1_bps,sponsor_l2_bps")
      .eq("slug", "digital-cds-v1")
      .maybeSingle();
    const { data: offers } = await supabase
      .from("partner_offers")
      .select("slug,commissions_enabled")
      .eq("slug", "40-day-creator-development-plan")
      .maybeSingle();
    console.log("");
    console.log("Seed plan digital-cds-v1:", plans ?? "NOT FOUND");
    console.log("Seed offer CDS:", offers ?? "NOT FOUND");
  }

  // Existing customer surface still reachable
  const purchasesProbe = await supabase.from("purchases").select("id").limit(1);
  console.log("");
  console.log(
    `Existing purchases table readable: ${purchasesProbe.error ? `ERR ${purchasesProbe.error.message}` : "OK"}`
  );

  console.log("");
  if (missing.length || !purchaseCols.attributedPartnerId || !purchaseCols.partnerAttributionId) {
    console.log("RESULT: Migration 013 NOT fully applied.");
    console.log("Missing tables:", missing.length ? missing.join(", ") : "(none)");
    if (!purchaseCols.attributedPartnerId || !purchaseCols.partnerAttributionId) {
      console.log("Missing purchase attribution columns.");
    }
    if (errors.length) console.log("Other errors:", errors.join(" | "));
    console.log("\nApply supabase/migrations/013_partner_platform.sql in Supabase SQL Editor for this project.");
    process.exit(1);
  }

  if (errors.length) {
    console.log("RESULT: Tables present but some probes failed.");
    console.log(errors.join("\n"));
    process.exit(1);
  }

  console.log("RESULT: Migration 013 verified present on this project.");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
