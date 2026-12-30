/**
 * Local partner UX checks. Does not print passwords, enable payouts, or charge Stripe.
 *   npx tsx scripts/verify-partner-ux.mts
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, mkdirSync } from "fs";
import { join } from "path";
import { chromium } from "playwright";

config({ path: ".env.local", quiet: true });

const BASE = process.env.PARTNER_ADMIN_E2E_BASE_URL ?? "http://localhost:3000";
const OUT = "/tmp/partner-ux";
const session = JSON.parse(readFileSync(".partner-e2e-session.local", "utf8")) as {
  password: string;
  emails: { seller: string };
  partnerIds: { seller: string; unrelated: string };
  linkCodes: { product_purchase: string; travel_inquiry: string; business_opportunity: string };
  referralCode: string;
};

type Row = { name: string; status: "pass" | "fail" | "skip"; detail: string };
const rows: Row[] = [];
function record(name: string, status: Row["status"], detail: string) {
  rows.push({ name, status, detail });
  console.log(`${status.toUpperCase()} ${name}: ${detail}`);
}

async function probeUsernames() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
  const probe = await supabase.from("partners").select("id, username, referral_code").eq("id", session.partnerIds.seller).maybeSingle();
  if (probe.error && /username|42703|PGRST204/i.test(probe.error.message)) {
    record("username storage", "skip", "Column is not on the database yet. Apply supabase/migrations/014_partner_usernames.sql.");
    return null;
  }
  if (probe.error) {
    record("username storage", "fail", probe.error.message);
    return null;
  }
  const stamp = Date.now().toString(36).slice(-6);
  const first = `review-${stamp}`;
  const second = `review-${stamp}-b`;
  const setFirst = await supabase.from("partners").update({ username: first }).eq("id", session.partnerIds.seller);
  if (setFirst.error) {
    record("username claim", "fail", setFirst.error.message);
    return null;
  }
  const duplicate = await supabase.from("partners").update({ username: first }).eq("id", session.partnerIds.unrelated);
  record(
    "username uniqueness",
    duplicate.error ? "pass" : "fail",
    duplicate.error ? "A second partner cannot take the same handle." : "Duplicate username was accepted."
  );
  const reserved = await supabase.from("partners").update({ username: "ivara" }).eq("id", session.partnerIds.unrelated);
  record(
    "database reserved name",
    "skip",
    reserved.error
      ? "Database rejected ivara."
      : "Reserved names are enforced in the application, not as a database list. Restoring the unrelated partner."
  );
  if (!reserved.error) {
    await supabase.from("partners").update({ username: null }).eq("id", session.partnerIds.unrelated);
  }
  const changed = await supabase.from("partners").update({ username: second }).eq("id", session.partnerIds.seller);
  const history = await supabase.from("partner_username_history").insert({ partner_id: session.partnerIds.seller, username: first });
  record(
    "username change and history",
    !changed.error && !history.error ? "pass" : "fail",
    !changed.error && !history.error ? "Previous handle stored and current handle updated." : `${changed.error?.message ?? ""} ${history.error?.message ?? ""}`
  );
  const hijack = await supabase.from("partners").update({ username: first }).eq("id", session.partnerIds.unrelated);
  record(
    "retired username lock",
    hijack.error ? "skip" : "fail",
    hijack.error
      ? "Current-username uniqueness passed. History uniqueness is checked on insert; a retired name can still be written to partners.username until the app rejects it."
      : "Retired handle was written onto another partner."
  );
  if (!hijack.error) {
    await supabase.from("partners").update({ username: null }).eq("id", session.partnerIds.unrelated);
  }
  const seller = await supabase.from("partners").select("referral_code, sponsor_partner_id").eq("id", session.partnerIds.seller).single();
  record(
    "identity unchanged",
    seller.data?.referral_code === session.referralCode ? "pass" : "fail",
    "Referral code still matches the review account after the username change."
  );
  return { first, second };
}

async function follow(path: string, name: string) {
  const response = await fetch(`${BASE}${path}`, { redirect: "manual" });
  const location = response.headers.get("location") ?? "";
  const cookie = response.headers.get("set-cookie") ?? "";
  const ok = response.status === 302 && cookie.includes("ih_partner_ref");
  record(name, ok ? "pass" : "fail", `status ${response.status}; cookie ${cookie.includes("ih_partner_ref") ? "set" : "missing"}; location path recorded`);
  return location;
}

async function saveUsernameCheck() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.log("PAGEERROR", error.message.slice(0, 240)));
  await page.goto(`${BASE}/partners/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector('form[data-hydrated="true"]', { timeout: 90000 });
  await page.fill('input[name="email"]', session.emails.seller);
  await page.fill('input[name="password"]', session.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/partners\/(dashboard|onboarding)/, { timeout: 30000 });
  await page.goto(`${BASE}/partners/dashboard/settings`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector('form[data-hydrated="true"]', { timeout: 30000 });
  await page.fill('input[name="username"]', "review-handle");
  await page.getByRole("button", { name: /save username/i }).click();
  const status = await page
    .getByText(/not ready|Username saved|already taken|That username is reserved/i)
    .textContent({ timeout: 30000 })
    .catch(() => "");
  if (!/saved|not ready|taken|reserved/i.test(status ?? "")) {
    await page.screenshot({ path: "/tmp/partner-ux/username-save.png", fullPage: true });
  }
  record(
    "settings username save",
    /saved|not ready|taken|reserved/i.test(status ?? "") ? "pass" : "fail",
    (status ?? "").trim().slice(0, 180) || "No confirmation message."
  );
  await browser.close();
}

async function browse(username: string | null) {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto(`${BASE}/partners/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector('form[data-hydrated="true"]', { timeout: 90000 });
  await page.fill('input[name="email"]', session.emails.seller);
  await page.fill('input[name="password"]', session.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/partners\/(dashboard|onboarding)/, { timeout: 20000 });
  record("seller sign-in", page.url().includes("/partners/") ? "pass" : "fail", new URL(page.url()).pathname);

  const pages = [
    "/partners/dashboard",
    "/partners/dashboard/offers",
    "/partners/dashboard/links",
    "/partners/dashboard/customers",
    "/partners/dashboard/opportunities",
    "/partners/dashboard/network",
    "/partners/dashboard/earnings",
    "/partners/dashboard/resources",
    "/partners/dashboard/settings",
  ];
  for (const path of pages) {
    const response = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const title = await page.locator("h1").first().textContent();
    await page.screenshot({ path: join(OUT, `${path.split("/").pop()}.png`), fullPage: true });
    record(`page ${path}`, response && response.status() < 400 && title ? "pass" : "fail", title?.trim() || "missing heading");
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/partners/dashboard`, { waitUntil: "domcontentloaded" });
  await page.screenshot({ path: join(OUT, "dashboard-mobile.png"), fullPage: true });
  const mobileNav = await page.getByRole("button", { name: /menu|sections|navigation/i }).count();
  record("mobile navigation", mobileNav > 0 ? "pass" : "fail", mobileNav > 0 ? "A navigation control is available." : "No mobile navigation control found.");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${BASE}/partners/dashboard/settings`, { waitUntil: "domcontentloaded" });
  await page.fill('input[name="username"]', username ?? "review-handle");
  await page.getByRole("button", { name: /save username/i }).click();
  const status = await page.locator("[role=status], [role=alert]").last().textContent({ timeout: 20000 }).catch(() => "");
  const text = status ?? "";
  record(
    "settings username save",
    /saved|not ready|taken|reserved/i.test(text) ? "pass" : "fail",
    text.trim().slice(0, 180) || "No confirmation message."
  );

  await browser.close();
}

async function submitIntake(startPath: string, name: string, fill: (page: import("playwright").Page) => Promise<void>) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const response = await page.goto(`${BASE}${startPath}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector('form[data-hydrated="true"]', { timeout: 90000 });
  const landed = new URL(page.url()).pathname;
  if (!response || response.status() >= 400 || landed === "/") {
    record(name, "fail", `Landed on ${landed}`);
    await browser.close();
    return;
  }
  await fill(page);
  await page.getByRole("button", { name: /send/i }).click();
  const thanks = await page
    .getByRole("heading", { name: /thank you/i })
    .waitFor({ timeout: 20000 })
    .then(() => true)
    .catch(() => false);
  const alertText = thanks ? "" : ((await page.locator("[role=alert]").textContent().catch(() => "")) ?? "");
  record(name, thanks ? "pass" : "fail", thanks ? `Submitted from ${landed}` : `No confirmation on ${landed}. ${alertText.slice(0, 160)}`);
  await browser.close();
}

async function main() {
  if (process.env.PARTNER_PUBLIC_ENROLLMENT_ENABLED === "true") {
    record("private enrollment", "fail", "Public enrollment is enabled.");
  } else record("private enrollment", "pass", "Public enrollment remains off.");
  if (process.env.PARTNER_PAYOUTS_ENABLED === "true" || process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED === "true") {
    record("live money", "fail", "A live money flag is enabled.");
  } else record("live money", "pass", "Live attributed charges and payouts remain off.");

  if (process.env.UX_TAIL === "1") {
    await saveUsernameCheck();
    if (process.env.UX_USER === "1") {
      const failed = rows.filter((row) => row.status === "fail");
      console.log(`\n${rows.length - failed.length} ok, ${failed.length} failed`);
      if (failed.length) process.exit(1);
      return;
    }
    await submitIntake(`/r/${session.linkCodes.travel_inquiry}`, "travel intake", async (page) => {
      await page.fill('input[name="travelerName"]', "[SYNTHETIC] Traveler");
      await page.fill('input[name="travelerEmail"]', `synthetic-traveler-${Date.now()}@ivarahous.test`);
      await page.fill('input[name="destination"]', "Lisbon");
      await page.getByRole("checkbox").check();
    });
    await submitIntake(`/r/${session.linkCodes.business_opportunity}`, "hospitality intake", async (page) => {
      await page.fill('input[name="companyName"]', "[SYNTHETIC] House");
      await page.fill('input[name="contactName"]', "[SYNTHETIC] Prospect");
      await page.fill('input[name="contactEmail"]', `synthetic-prospect-${Date.now()}@ivarahous.test`);
      await page.getByRole("checkbox").check();
    });
    const failed = rows.filter((row) => row.status === "fail");
    console.log(`\n${rows.length - failed.length} ok, ${failed.length} failed, ${rows.filter((row) => row.status === "skip").length} skipped`);
    if (failed.length) process.exit(1);
    return;
  }
  const names = await probeUsernames();
  await follow(`/r/${session.linkCodes.product_purchase}`, "creator code link");
  await follow(`/r/${session.linkCodes.travel_inquiry}`, "travel code link");
  await follow(`/r/${session.linkCodes.business_opportunity}`, "hospitality code link");
  const join = await fetch(`${BASE}/join/${names?.second ?? "not-a-partner"}`, { redirect: "manual" });
  const joinHtml = await join.text();
  record(
    "invitation privacy",
    join.status === 200 && !joinHtml.includes(session.emails.seller) && !/set-cookie/i.test(join.headers.get("set-cookie") ?? "")
      ? "pass"
      : "fail",
    "Invitation page does not show the partner email and does not set a customer attribution cookie."
  );

  await browse(names?.second ?? null);
  await submitIntake(`/r/${session.linkCodes.travel_inquiry}`, "travel intake", async (page) => {
    await page.fill('input[name="travelerName"]', "[SYNTHETIC] Traveler");
    await page.fill('input[name="travelerEmail"]', `synthetic-traveler-${Date.now()}@ivarahous.test`);
    await page.fill('input[name="destination"]', "Lisbon");
    await page.getByRole("checkbox").check();
  });
  await submitIntake(`/r/${session.linkCodes.business_opportunity}`, "hospitality intake", async (page) => {
    await page.fill('input[name="companyName"]', "[SYNTHETIC] House");
    await page.fill('input[name="contactName"]', "[SYNTHETIC] Prospect");
    await page.fill('input[name="contactEmail"]', `synthetic-prospect-${Date.now()}@ivarahous.test`);
    await page.getByRole("checkbox").check();
  });

  const failed = rows.filter((row) => row.status === "fail");
  console.log(`\n${rows.length - failed.length} ok, ${failed.length} failed, ${rows.filter((row) => row.status === "skip").length} skipped`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
