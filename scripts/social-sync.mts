/**
 * Manual social sync. Does not print tokens.
 *   npx tsx scripts/social-sync.mts --dry-run
 *   npx tsx scripts/social-sync.mts --live-preview
 *   npx tsx scripts/social-sync.mts
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ path: ".env.production.local", quiet: true });

async function main() {
  const mode = process.argv.includes("--dry-run")
    ? "plan"
    : process.argv.includes("--live-preview")
      ? "live-preview"
      : "write";
  const { runSocialSync } = await import("../src/lib/social/sync-run");
  const report = await runSocialSync(mode);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Social sync failed.";
  console.error(message);
  process.exit(1);
});
