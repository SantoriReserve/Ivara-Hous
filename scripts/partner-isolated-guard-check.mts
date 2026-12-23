/**
 * Confirms isolated partner tests refuse production and missing config.
 * Does not load .env.local and does not print secrets.
 *
 *   npx tsx scripts/partner-isolated-guard-check.mts
 */
import { spawnSync } from "child_process";
import { existsSync } from "fs";
import { resolve } from "path";
import { PRODUCTION_SUPABASE_HOST } from "./partner-isolated-env.mts";

function runTsx(args: string[]) {
  return spawnSync("npx", ["tsx", ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
}

function expectFail(label: string, result: ReturnType<typeof runTsx>, needle: string) {
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.status === 0 || !output.includes(needle)) {
    console.error(`FAIL ${label}`);
    console.error(output);
    process.exit(1);
  }
  console.log(`PASS ${label}`);
}

if (!existsSync(resolve(process.cwd(), ".env.test.local"))) {
  expectFail(
    "missing .env.test.local stops synthetic runner",
    runTsx(["scripts/partner-digital-workflow.mts"]),
    "Missing .env.test.local"
  );
  expectFail(
    "missing .env.test.local stops Stripe integration runner",
    runTsx(["scripts/partner-stripe-integration.mts"]),
    "Missing .env.test.local"
  );
} else {
  console.log("SKIP missing-file check: .env.test.local is present");
}

const production = spawnSync(
  "npx",
  [
    "tsx",
    "-e",
    `import { assertIsolatedSupabase } from "./scripts/partner-isolated-env.mts";
     process.env.NEXT_PUBLIC_SUPABASE_URL = "https://${PRODUCTION_SUPABASE_HOST}";
     process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-placeholder";
     process.env.SUPABASE_SERVICE_ROLE_KEY = "service-placeholder";
     assertIsolatedSupabase();`,
  ],
  { cwd: process.cwd(), encoding: "utf8" }
);
expectFail(
  "production Supabase host is refused",
  production,
  "Refusing to run against production Supabase project plwxhpfanbfoomqswhir"
);

console.log("Isolated guard checks passed.");
