/**
 * Manual partner job runner for isolated private testing.
 *   npx tsx scripts/run-partner-jobs.mts --job=approve
 *   npx tsx scripts/run-partner-jobs.mts --job=dormancy --dry-run
 *
 * Loads `.env.test.local` only. Refuses production Supabase project
 * `plwxhpfanbfoomqswhir` and stops when isolated test configuration is missing.
 */
import { requireIsolatedPartnerDatabase } from "./partner-isolated-env.mts";

async function main() {
  requireIsolatedPartnerDatabase();
  const job = process.argv.includes("--job=dormancy") ? "dormancy" : "approve";
  const dryRun = process.argv.includes("--dry-run");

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
