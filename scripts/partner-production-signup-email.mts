/**
 * Production registration email-link check against https://www.ivarahous.com.
 * Opens the actual confirmation email. Does not administratively confirm the user.
 * Cleans up the synthetic account afterwards. Does not print passwords or tokens.
 *
 *   BASE_URL=https://www.ivarahous.com npx tsx scripts/partner-production-signup-email.mts
 */
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { randomBytes } from "crypto";

config({ path: ".env.local", quiet: true });

const BASE = process.env.BASE_URL ?? "https://www.ivarahous.com";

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
  if (!created.email_addr || !created.sid_token) throw new Error("Disposable inbox could not be created.");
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
    ).then((r) => r.json())) as { list?: Array<{ mail_id: string }> };
    for (const mail of list.list ?? []) {
      const full = (await fetch(
        `https://api.guerrillamail.com/ajax.php?f=fetch_email&sid_token=${encodeURIComponent(sid)}&email_id=${encodeURIComponent(mail.mail_id)}`
      ).then((r) => r.json())) as { mail_body?: string; mail_subject?: string };
      const body = `${full.mail_subject ?? ""}\n${full.mail_body ?? ""}`;
      const link = extractLinks(body).find(
        (url) =>
          /auth\/v1\/verify|auth\/callback|token_hash=|type=signup|type=email/i.test(url) &&
          !/guerrillamail|unsubscribe/i.test(url)
      );
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
  return null;
}

async function findCreatedUser(admin: ReturnType<typeof createClient>, email: string) {
  for (let page = 1; page <= 10; page += 1) {
    const listed = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const created = listed.data.users.find((user) => user.email === email);
    if (created) return created;
    if ((listed.data.users?.length ?? 0) < 200) break;
  }
  return null;
}

async function cleanupCreated(admin: ReturnType<typeof createClient>, email: string) {
  const created = await findCreatedUser(admin, email);
  if (!created) return;
  const { data: partner } = await admin.from("partners").select("id").eq("user_id", created.id).maybeSingle();
  if (partner?.id) {
    await admin.from("partner_username_history").delete().eq("partner_id", partner.id);
    await admin.from("partner_links").delete().eq("partner_id", partner.id);
    await admin.from("partner_agreement_acceptances").delete().eq("partner_id", partner.id);
    await admin.from("partner_program_applications").delete().eq("partner_id", partner.id);
    await admin.from("partners").delete().eq("id", partner.id);
  }
  await admin.auth.admin.deleteUser(created.id);
}

async function main() {
  const inbox = await guerrillaInbox();
  const password = `Pr-${randomBytes(16).toString("base64url")}`;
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
    await page.locator('input[name="fullName"]').fill("Production Email Partner");
    await page.locator('input[name="email"]').fill(inbox.email_addr);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('input[name="confirmPassword"]').fill(password);
    const box = page.getByRole("combobox", { name: /Country or territory/i });
    await box.click();
    await box.fill("United States");
    await page.getByRole("option", { name: "United States", exact: true }).click();
    await page.getByLabel("Share the 40-Day Creator Development Plan with creators I know").check();
    await page
      .getByLabel("I agree to Ivara Hous storing this registration and contacting me about onboarding.")
      .check();
    await page.getByRole("button", { name: "Join Ivara Partners" }).click();
    await page.getByRole("heading", { name: "Verify your email" }).waitFor({ timeout: 30000 });
    record("production signup submitted", "pass", "Production registration asked for email verification.");

    const created = await findCreatedUser(admin, inbox.email_addr);
    record(
      "production account unconfirmed before link",
      created && !created.email_confirmed_at ? "pass" : "fail",
      created?.email_confirmed_at ? "Account was confirmed before the email link." : "Account exists and is unconfirmed."
    );

    const link = await waitForSignupLink(inbox.sid_token);
    if (!link) {
      record("production signup email received", "fail", "No confirmation link arrived.");
      return;
    }
    const parsed = new URL(link);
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
      "production signup email received",
      "pass",
      `Confirmation link host ${parsed.host}${parsed.pathname}; ${redirectSummary}.`
    );

    await page.goto(link, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(8000);
    const after = new URL(page.url());
    const confirmed = await findCreatedUser(admin, inbox.email_addr);
    const search = new URLSearchParams(after.search);
    search.delete("code");
    search.delete("token");
    search.delete("token_hash");
    record(
      "production email link opened",
      confirmed?.email_confirmed_at ? "pass" : "fail",
      confirmed?.email_confirmed_at
        ? `Account confirmed. Browser at ${after.host}${after.pathname}${search.toString() ? `?${search.toString()}` : ""}.`
        : "Account was not confirmed after opening the email link."
    );

    if (after.pathname.includes("/partners/onboarding")) {
      record("production email link session", "pass", "Confirmation opened partner onboarding.");
    } else {
      await page.goto(`${BASE}/partners/login`, { waitUntil: "networkidle" });
      await page.locator('form[data-hydrated="true"]').waitFor({ timeout: 20000 });
      await page.locator('input[name="email"]').fill(inbox.email_addr);
      await page.locator('input[name="password"]').fill(password);
      await page.getByRole("button", { name: "Sign In" }).click();
      await page.waitForTimeout(4000);
      const signed = new URL(page.url());
      record(
        "production sign-in after email link",
        signed.pathname.includes("/partners/onboarding") || signed.pathname.includes("/partners/dashboard")
          ? "pass"
          : "fail",
        `Password sign-in after confirmation reached ${signed.pathname}.`
      );
    }
  } catch (error) {
    record("production signup email", "fail", error instanceof Error ? error.message : String(error));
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
