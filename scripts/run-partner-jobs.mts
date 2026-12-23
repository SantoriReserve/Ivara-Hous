/**
 * Manual partner job runner for private testing.
 *   npx tsx scripts/run-partner-jobs.mts --job=approve
 *   npx tsx scripts/run-partner-jobs.mts --job=dormancy --dry-run
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ path: ".env.production.local", quiet: true });

async function main() {
  const job = process.argv.includes("--job=dormancy") ? "dormancy" : "approve";
  const dryRun = process.argv.includes("--dry-run");

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("Missing Supabase env. Add keys to .env.local first.");
    process.exit(1);
  }

  if (job === "approve") {
    const { approveEligibleCommissions } = await import("../src/lib/partner/commission-service");
    const result = await approveEligibleCommissions();
    console.log("approve-commissions", result);
    return;
  }

  const { markDormantPartners } = await import("../src/lib/partner/partner-jobs");
  const result = await markDormantPartners({ dryRun });
  console.log("dormancy", result);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
