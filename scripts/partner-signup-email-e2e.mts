/**
 * Registers a partner through the local UI, opens the actual signup email link,
 * completes onboarding, saves a username, and checks the username offer redirect.
 *
 *   BASE_URL=http://localhost:3000 npx tsx scripts/partner-signup-email-e2e.mts
 *
 * Does not administratively confirm the user. Does not print passwords or tokens.
 */
import { chromium, type Page } from "playwright";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { requireIsolatedPartnerDatabase } from "./partner-isolated-env.mts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

type Step = { name: string; status: "pass" | "fail" | "skip"; detail: string };
const steps: Step[] = [];
function record(name: string, status: Step["status"], detail: string) {
  steps.push({ name, status, detail });
  console.log(`${status.toUpperCase()} ${name}: ${detail}`);
}

async function guerrillaInbox() {
  const created = (await fetch(
    "https://api.guerrillamail.com/ajax.php?f=get_email_address&lang=en"
  ).then((r) => r.json())) as { email_addr: string; sid_token: string };
  if (!created.email_addr || !created.sid_token) {
    throw new Error("Disposable inbox could not be created.");
  }
  return created;
}

function extractLinks(body: string): string[] {
  return (body.match(/https?:\/\/[^\s"'<>]+/g) ?? []).map((url) =>
    url.replace(/&amp;/g, "&").replace(/[),.;]+$/, "")
  );
}

async function waitForSignupLink(sid: string, timeoutMs = 150_000): Promise<string | null> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const list = (await fetch(
      `https://api.guerrillamail.com/ajax.php?f=check_email&sid_token=${encodeURIComponent(sid)}&seq=0`
    ).then((r) => r.json())) as { list?: Array<{ mail_id: string; mail_subject?: string }> };
    for (const mail of list.list ?? []) {
      const full = (await fetch(
        `https://api.guerrillamail.com/ajax.php?f=fetch_email&sid_token=${encodeURIComponent(sid)}&email_id=${encodeURIComponent(mail.mail_id)}`
      ).then((r) => r.json())) as { mail_body?: string; mail_subject?: string };
      const body = `${full.mail_subject ?? ""}\n${full.mail_body ?? ""}`;
      const link = extractLinks(body).find(
        (url) =>
          /auth\/v1\/verify|auth\/callback|token_hash=|type=signup|type=email|type=magiclink/i.test(
            url
          ) && !/guerrillamail|unsubscribe/i.test(url)
      );
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
  return null;
}

async function chooseCountry(page: Page, name: string) {
  const box = page.getByRole("combobox", { name: /Country or territory/i });
  await box.click();
  await box.fill(name);
  await page.getByRole("option", { name, exact: true }).click();
}

async function waitForStep(page: Page, title: string) {
  await page.getByText(`: ${title}`).waitFor({ timeout: 20000 });
}

async function completeOnboarding(page: Page, username: string) {
  await page.getByRole("button", { name: "Begin" }).click();
  await waitForStep(page, "Your profile");
  await page.locator('input[name="fullName"]').fill("Email Link Partner");
  await page.locator('input[name="username"]').fill(username);
  await page.locator('select[name="timezone"]').selectOption("America/New_York");
  await page.getByRole("button", { name: "Save & Continue" }).click();

  await waitForStep(page, "Country");
  await chooseCountry(page, "United States");
  await page.getByRole("button", { name: "Save & Continue" }).click();

  await waitForStep(page, "How you plan to help");
  await page.getByLabel("Share the 40-Day Creator Development Plan with creators I know").check();
  await page.getByLabel("Personal network").check();
  await page.getByRole("button", { name: "Save & Continue" }).click();

  await waitForStep(page, "What you may introduce");
  await page.getByLabel("I have reviewed these offers and will use only the approved claims.").check();
  await page.getByRole("button", { name: "Save & Continue" }).click();

  await waitForStep(page, "Conversations");
  await page.getByLabel("I understand these boundaries.").check();
  await page.getByRole("button", { name: "Save & Continue" }).click();

  await waitForStep(page, "Knowledge check");
  await page
    .getByLabel("Partners may earn commissions on eligible verified sales; earnings are not guaranteed.")
    .check();
  await page.getByLabel("No. Commissions come from eligible customer sales.").check();
  await page.getByLabel("Results vary by effort and market fit; nothing is guaranteed.").check();
  await page
    .getByLabel("Introduce them through Ivara's intake form; Ivara handles all coordination.")
    .check();
  await page.getByLabel("It is reversed.").check();
  await page.getByLabel("No. Self-purchases are excluded.").check();
  await page
    .getByLabel(
      "Not yet. Live payouts stay disabled until founder approval and an accepted payment provider."
    )
    .check();
  await page.getByRole("button", { name: "Check Answers" }).click();
  await page.getByText("You can continue.").waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Continue" }).click();

  await waitForStep(page, "Compensation review");
  await page
    .getByLabel("I understand that earnings are not guaranteed and that inviting others does not create income.")
    .check();
  await page.getByRole("button", { name: "Save & Continue" }).click();

  await waitForStep(page, "Agreements");
  await page.getByLabel("I accept the Partner Terms.").check();
  await page.getByLabel("I accept the Privacy Notice.").check();
  await page.getByLabel("I accept the Marketing Rules.").check();
  await page.getByRole("button", { name: "Accept & Continue" }).click();

  await waitForStep(page, "Payout status");
  await page.getByLabel("I understand payouts are not currently available.").check();
  await page.getByRole("button", { name: "Save & Continue" }).click();

  await waitForStep(page, "Enter your dashboard");
  await page.getByRole("button", { name: "Enter Dashboard" }).click();
}

async function findCreatedUser(
  admin: ReturnType<typeof createClient>,
  email: string
) {
  for (let page = 1; page <= 10; page += 1) {
    const listed = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const created = listed.data.users.find((user) => user.email === email);
    if (created) return created;
    if ((listed.data.users?.length ?? 0) < 200) break;
  }
  return null;
}

async function cleanupCreated(
  admin: ReturnType<typeof createClient>,
  email: string
) {
  const created = await findCreatedUser(admin, email);
  if (!created) return;
  const { data: partner } = await admin.from("partners").select("id").eq("user_id", created.id).maybeSingle();
  if (partner?.id) {
    await admin.from("partner_username_history").delete().eq("partner_id", partner.id);
    await admin.from("partner_links").delete().eq("partner_id", partner.id);
    await admin.from("partner_agreement_acceptances").delete().eq("partner_id", partner.id);
    await admin.from("partner_program_applications").delete().eq("partner_id", partner.id);
    await admin.from("partner_referral_events").delete().eq("partner_id", partner.id);
    await admin.from("partners").delete().eq("id", partner.id);
  }
  await admin.auth.admin.deleteUser(created.id);
}

async function main() {
  requireIsolatedPartnerDatabase();
  const inbox = await guerrillaInbox();
  const password = `Em-${randomBytes(16).toString("base64url")}`;
  const username = `eml-${randomBytes(3).toString("hex")}`;
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );

  try {
    await page.goto(`${BASE}/partners/register`, { waitUntil: "networkidle" });
    await page.locator('form[data-hydrated="true"]').waitFor({ timeout: 20000 });
    await page.locator('input[name="fullName"]').fill("Email Link Partner");
    await page.locator('input[name="email"]').fill(inbox.email_addr);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('input[name="confirmPassword"]').fill(password);
    await chooseCountry(page, "United States");
    await page.getByLabel("Share the 40-Day Creator Development Plan with creators I know").check();
    await page
      .getByLabel("I agree to Ivara Hous storing this registration and contacting me about onboarding.")
      .check();
    await page.getByRole("button", { name: "Join Ivara Partners" }).click();

    const verifyHeading = page.getByRole("heading", { name: "Verify your email" });
    try {
      await verifyHeading.waitFor({ timeout: 30000 });
    } catch {
      const alerts = (await page.getByRole("alert").allTextContents()).map((text) => text.trim()).filter(Boolean);
      const body = (await page.locator("body").innerText()).slice(0, 500);
      record(
        "signup submitted",
        "fail",
        alerts.length
          ? `Registration returned: ${alerts.join(" | ")}`
          : `Verification heading did not appear. Page started with: ${body.replace(/\s+/g, " ")}`
      );
      return;
    }
    record("signup submitted", "pass", "Registration asked for email verification instead of opening a session.");

    const created = await findCreatedUser(admin, inbox.email_addr);
    record(
      "account remains unconfirmed before email link",
      created && !created.email_confirmed_at ? "pass" : "fail",
      created
        ? created.email_confirmed_at
          ? "Auth user was confirmed without opening the email link."
          : "Auth user exists and is unconfirmed."
        : "Auth user was not found after registration."
    );

    const loginPage = await browser.newPage();
    await loginPage.goto(`${BASE}/partners/login`, { waitUntil: "networkidle" });
    await loginPage.locator('form[data-hydrated="true"]').waitFor({ timeout: 20000 });
    await loginPage.locator('input[name="email"]').fill(inbox.email_addr);
    await loginPage.locator('input[name="password"]').fill(password);
    await loginPage.getByRole("button", { name: "Sign In" }).click();
    await loginPage.waitForTimeout(2500);
    const loginUrl = loginPage.url();
    const loginAlert = loginPage.getByRole("alert");
    const loginBlocked =
      loginUrl.includes("/partners/login") ||
      ((await loginAlert.count()) > 0 && !(await loginPage.url()).includes("/partners/onboarding"));
    record(
      "unverified login blocked",
      loginBlocked ? "pass" : "fail",
      `After unverified sign-in the browser was at ${new URL(loginUrl).pathname}.`
    );
    await loginPage.close();

    const link = await waitForSignupLink(inbox.sid_token);
    if (!link) {
      record("signup email received", "fail", "No confirmation link arrived in the disposable inbox.");
      return;
    }
    const parsed = new URL(link);
    const paramNames = [...parsed.searchParams.keys()].join(",");
    let redirectSummary = "redirect_to missing";
    const redirectTo = parsed.searchParams.get("redirect_to");
    if (redirectTo) {
      try {
        const redirectUrl = new URL(redirectTo);
        redirectSummary = `redirect_to ${redirectUrl.host}${redirectUrl.pathname}${redirectUrl.search}`;
      } catch {
        redirectSummary = "redirect_to unreadable";
      }
    }
    record(
      "signup email received",
      "pass",
      `Inbox received a confirmation link for ${parsed.host}${parsed.pathname} with params ${paramNames || "none"}; ${redirectSummary}.`
    );

    const redirects: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) {
        const current = new URL(frame.url());
        const names = [...current.searchParams.keys()].join(",");
        redirects.push(`${current.host}${current.pathname}${names ? `?${names}` : ""}`);
      }
    });
    await page.goto(link, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(8000);
    const afterLink = new URL(page.url());
    const afterSearch = new URLSearchParams(afterLink.search);
    afterSearch.delete("code");
    afterSearch.delete("token");
    afterSearch.delete("token_hash");
    afterSearch.delete("access_token");
    afterSearch.delete("refresh_token");
    const confirmed = await findCreatedUser(admin, inbox.email_addr);
    const landedOnboarding = afterLink.pathname.includes("/partners/onboarding");
    record(
      "email link opened",
      confirmed?.email_confirmed_at ? "pass" : "fail",
      confirmed?.email_confirmed_at
        ? `Email link confirmed the account. Browser at ${afterLink.host}${afterLink.pathname}${afterSearch.toString() ? `?${afterSearch.toString()}` : ""}. Redirects: ${redirects.slice(-8).join(" -> ") || "none"}.`
        : `Email link did not confirm the account. Browser at ${afterLink.host}${afterLink.pathname}.`
    );
    if (!confirmed?.email_confirmed_at) return;

    if (!landedOnboarding) {
      await page.goto(`${BASE}/partners/login`, { waitUntil: "networkidle" });
      await page.locator('form[data-hydrated="true"]').waitFor({ timeout: 20000 });
      await page.locator('input[name="email"]').fill(inbox.email_addr);
      await page.locator('input[name="password"]').fill(password);
      await page.getByRole("button", { name: "Sign In" }).click();
      await page.waitForURL(/\/partners\/(onboarding|dashboard)/, { timeout: 30000 });
      record(
        "verified partner can sign in after email link",
        page.url().includes("/partners/onboarding") ? "pass" : "fail",
        `After the confirmation link, password sign-in reached ${new URL(page.url()).pathname}.`
      );
    } else {
      record(
        "email link established onboarding session",
        "pass",
        "The confirmation link opened onboarding without a separate sign-in."
      );
    }

    await completeOnboarding(page, username);
    await page.waitForURL(/\/partners\/dashboard/, { timeout: 30000 });
    record("onboarding completed", "pass", "Verified partner finished agreements and reached the dashboard.");

    await page.goto(`${BASE}/partners/dashboard/settings`, { waitUntil: "networkidle" });
    const current = await page.locator('input[name="username"]').inputValue();
    record(
      "username saved",
      current === username ? "pass" : "fail",
      current === username ? "Onboarding stored the chosen username." : "Username was not stored during onboarding."
    );

    const offer = await page.request.get(`${BASE}/r/${username}/creator-system`, { maxRedirects: 0 });
    const location = offer.headers()["location"] ?? "";
    const cookie = offer.headers()["set-cookie"] ?? "";
    record(
      "username offer link",
      offer.status() === 302 && location.includes("/creator-development/plan") && cookie.includes("ih_partner_ref")
        ? "pass"
        : "fail",
      `Offer link status ${offer.status()} redirected to ${location || "none"}.`
    );

    await page.goto(`${BASE}/join/${username}`, { waitUntil: "networkidle" });
    const continueHref = await page.getByRole("link", { name: "Continue to registration" }).getAttribute("href");
    record(
      "join link passes sponsor",
      continueHref?.includes(`sponsor=${username}`) ? "pass" : "fail",
      `Join page continue link was ${continueHref ?? "missing"}.`
    );

    await page.goto(`${BASE}/partners/dashboard/links`, { waitUntil: "networkidle" });
    const linkValues = await page.locator("input").evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value)
    );
    const linksHaystack = `${await page.locator("body").innerText()}\n${linkValues.join("\n")}`;
    record(
      "dashboard username links",
      linksHaystack.includes(`/r/${username}/creator-system`) ? "pass" : "fail",
      linksHaystack.includes(`/r/${username}/creator-system`)
        ? "Links page lists the username creator-system URL."
        : "Links page did not list the username creator-system URL."
    );
  } catch (error) {
    record("signup email e2e", "fail", error instanceof Error ? error.message : String(error));
  } finally {
    await browser.close();
    await cleanupCreated(admin, inbox.email_addr);
  }

  const failed = steps.filter((step) => step.status === "fail");
  console.log(`\nRESULT: ${failed.length ? "FAILED" : "PASSED"} (${steps.length} checks)`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
