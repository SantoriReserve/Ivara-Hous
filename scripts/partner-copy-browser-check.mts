/**
 * Browser-check public copy and join/register sponsor pass-through on a running site.
 *   BASE_URL=http://localhost:3000 npx tsx scripts/partner-copy-browser-check.mts
 */
import { chromium } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

type Step = { name: string; status: "pass" | "fail"; detail: string };
const steps: Step[] = [];
function record(name: string, ok: boolean, detail: string) {
  steps.push({ name, status: ok ? "pass" : "fail", detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    for (const viewport of [
      { name: "desktop", width: 1280, height: 800 },
      { name: "mobile", width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      await page.goto(`${BASE}/partners/program`, { waitUntil: "networkidle" });
      const program = await page.locator("body").innerText();
      record(
        `${viewport.name} program copy`,
        program.includes("Membership is free") &&
          program.includes("From registration to a reviewed commission") &&
          !program.includes("planned to be free") &&
          !program.includes("From an application to a reviewed commission"),
        "Program page states free membership and registration wording."
      );

      await page.goto(`${BASE}/partners/login`, { waitUntil: "networkidle" });
      const login = await page.locator("body").innerText();
      record(
        `${viewport.name} login copy`,
        login.includes("Need a partner account?") && !login.includes("Invited by Ivara Hous?"),
        "Ordinary partner login does not use invitation-only wording."
      );

      await page.goto(`${BASE}/partners/register`, { waitUntil: "networkidle" });
      const register = await page.locator("body").innerText();
      record(
        `${viewport.name} register copy`,
        register.includes("Join Ivara Partners") && register.includes("Self-service enrollment is open."),
        "Register page states automatic enrollment."
      );
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE}/creator-application`, { waitUntil: "networkidle" });
    const creator = await page.locator("body").innerText();
    record(
      "creator application copy",
      creator.includes("written campaign terms") && !creator.includes("no fees, exclusivity, or contracts"),
      "Creator application no longer says there are no contracts."
    );

    await page.goto(`${BASE}/join/example-partner`, { waitUntil: "networkidle" });
    const join = await page.locator("body").innerText();
    const href = await page.getByRole("link", { name: "Continue to registration" }).getAttribute("href");
    record(
      "unknown join link",
      join.includes("Continue to registration") && href === "/partners/register",
      `Unknown username join page continues to ${href ?? "missing"}.`
    );

    const travel = await page.goto(`${BASE}/partners/intro/travel`, { waitUntil: "networkidle" });
    record(
      "travel intake route",
      (travel?.status() ?? 0) === 200,
      `Travel intake returned ${travel?.status() ?? "no response"}.`
    );
    const opportunity = await page.goto(`${BASE}/partners/intro/opportunity`, { waitUntil: "networkidle" });
    record(
      "opportunity intake route",
      (opportunity?.status() ?? 0) === 200,
      `Opportunity intake returned ${opportunity?.status() ?? "no response"}.`
    );
  } finally {
    await browser.close();
  }

  const failed = steps.filter((step) => step.status === "fail");
  console.log(`\nRESULT: ${failed.length ? "FAILED" : "PASSED"} (${steps.length} checks)`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
